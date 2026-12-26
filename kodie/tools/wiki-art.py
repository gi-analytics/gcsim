"""Pictures for the wiki: the game's face icons, splash art and the namecards behind it for the page headers, and small item and enemy icons.

  python kodie/tools/wiki-art.py [--cache dir] [--out dir]     needs Pillow

Reads the entry lists build-wiki.mjs cached, downloads each picture once into <cache>/art, and writes WebP files
into <out>/a. A file name carries a hash of its source, so a changed picture gets a new address and an unchanged one is not
made again. <cache>/art.json maps the
game's picture name to the file; build-wiki.mjs reads it.
"""
import argparse
import hashlib
import io
import json
import re
import urllib.error
import urllib.request
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from pathlib import Path

from PIL import Image

RECIPE = b"1"  # change it to make every picture again
HERE = Path(__file__).resolve().parent
CDN = "https://static.nanoka.cc/assets/gi/"
WILDLIFE = {"CRITTER", "ANIMAL", "AVIARY", "FISH"}


def wanted(cache):
    """{picture name: kind} for everything the wiki shows."""
    versions = json.loads((cache / "versions.json").read_text("utf8"))
    out = {}
    for version in filter(None, (versions["live"], versions["beta"])):
        read = lambda name: json.loads((cache / version / f"{name}.json").read_text("utf8"))
        for c in read("character")["index"].values():
            if "Mannequin" in c["icon"]:
                continue
            out[c["icon"]] = "face"
            out[c["icon"].replace("UI_AvatarIcon_", "UI_Gacha_AvatarImg_")] = "splash"
        for c in read("character")["item"].values():  # the Traveler has no namecard
            if card := ((c.get("chara_info") or {}).get("namecard") or {}).get("icon"):
                out[card] = "card"
        for w in read("weapon")["index"].values():
            if not w.get("skin") and w["rank"] >= 3:
                out[w["icon"]] = "icon"
        for m in read("monster")["index"].values():
            if m["codex"] not in WILDLIFE and m["icon"]:
                out[m["icon"]] = "icon"
        sets = read("artifact")
        for set_id, a in sets["index"].items():
            if max(a["rank"]) >= 4:
                for icon in [a["icon"], *(p["icon"] for p in sets["item"][set_id]["parts"].values())]:
                    out[icon] = "icon"
        for kind in ("tower", "rolecombat", "leyline"):  # some endgame enemies are not in the Archive
            out.update((icon, "icon") for icon in re.findall(r'"icon": ?"(UI_MonsterIcon_[^"]+)"', (cache / version / f"{kind}.json").read_text("utf8")))
    return out


def download(job):
    name, folder = job
    path = folder / f"{name}.webp"
    if path.exists():
        return name, True
    for _ in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(f"{CDN}{name}.webp", headers={"User-Agent": "Mozilla/5.0"}), timeout=20) as r:
                path.write_bytes(r.read())
            return name, True
        except urllib.error.HTTPError as e:
            if e.code == 404:
                break
        except OSError:
            pass
    return name, False


def make(job):
    key, src, kind, out = job
    body = src.read_bytes()
    recipe = RECIPE + b"as is" if kind == "card" else RECIPE
    target = out / f"{key.replace('UI_', '')}-{hashlib.sha256(recipe + body).hexdigest()[:8]}.webp"
    if not target.exists() and kind == "card":  # 840 x 400 is all there is: keep the source untouched
        target.write_bytes(body)
    elif not target.exists():
        with Image.open(io.BytesIO(body)) as im:
            im = im.convert("RGBA")
            if kind == "icon":
                im.thumbnail((144, 144), Image.LANCZOS)
            im.save(target, "WEBP", quality=80 if kind == "splash" else 86, method=2 if kind == "splash" else 4)
    return key, target.name


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache", type=Path, default=HERE.parent / "cache" / "wiki")
    ap.add_argument("--art", type=Path, help="folder of the downloaded pictures (default <cache>/art)")
    ap.add_argument("--out", type=Path, default=HERE.parent / "wiki")
    args = ap.parse_args()
    art = args.art or args.cache / "art"
    art.mkdir(parents=True, exist_ok=True)
    (args.out / "a").mkdir(parents=True, exist_ok=True)
    want = wanted(args.cache)
    with ThreadPoolExecutor(12) as pool:
        have = dict(pool.map(download, [(name, art) for name in want]))
    jobs = [(name, art / f"{name}.webp", kind, args.out / "a") for name, kind in want.items() if have[name]]
    with ProcessPoolExecutor(5) as pool:
        made = dict(pool.map(make, jobs, chunksize=8))
    keep = set(made.values())
    for old in (args.out / "a").iterdir():
        if old.name not in keep:
            old.unlink()
    (args.cache / "art.json").write_text(json.dumps(dict(sorted(made.items())), indent=0), "utf8")
    size = sum(f.stat().st_size for f in (args.out / "a").iterdir())
    print(f"{len(made)} pictures, {size / 1e6:.1f} MB")
    print("not on the server:", ", ".join(n for n, ok in have.items() if not ok) or "none")
