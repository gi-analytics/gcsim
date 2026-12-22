package wriothesley

import (
	"math"
	"testing"

	_ "github.com/genshinsim/gcsim/internal/weapons/catalyst/apprentice"
	"github.com/genshinsim/gcsim/pkg/avatar"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/reactable"
	"github.com/genshinsim/gcsim/pkg/testhelper"
)

// C2 at five Edicts: ordinary Normal / Charged hits deal 125% / 130% of their original DMG in and out of Radiance; the
// converted hits' extra ratio needs Radiance. Four Edicts give nothing.
func TestC2OrdinaryRatios(t *testing.T) {
	c, _ := core.New(core.Opt{Seed: 1})
	c.Combat.SetPlayer(avatar.New(c, info.Point{}, 1))
	e := enemy.New(c, info.EnemyProfile{Level: 100, Resist: make(map[attributes.Element]float64), Pos: info.Coord{R: 1}})
	c.Combat.AddEnemy(e)
	prof := testhelper.DefaultProfile(keys.Wriothesley, keys.ApprenticesNotes)
	prof.Base.Cons = 2
	prof.Talents = info.TalentProfile{Attack: 10, Skill: 10, Burst: 10}
	idx, err := c.AddChar(prof)
	if err != nil {
		t.Fatal(err)
	}
	c.Player.SetActive(idx)
	if err := c.Init(); err != nil {
		t.Fatal(err)
	}
	w := c.Player.ByIndex(idx).Character.(*char)
	w.revelation = true
	w.AddStatus(skillKey, 600, true)
	for _, r := range []struct {
		edicts       int
		radiance     bool
		na, ca, conv float64
	}{{5, false, 0.25, 0.3, 0}, {5, true, 0.25, 0.3, 0.5}, {4, false, 0, 0, 0}, {4, true, 0, 0, 0}} {
		w.a4Stack = r.edicts
		if r.radiance {
			e.AddStatus(reactable.StellarConductRadianceKey, 600, true)
		} else {
			e.DeleteStatus(reactable.StellarConductRadianceKey)
		}
		for name, v := range map[string][2]float64{"normal": {w.c2RevelationNAMult(), r.na}, "charged": {w.c2RevelationCAMult(), r.ca}, "converted": {w.c2RevelationSSCMult(), r.conv}} {
			if math.Abs(v[0]-v[1]) > 1e-9 {
				t.Errorf("%d Edicts, Radiance %v, %s: %v, want %v", r.edicts, r.radiance, name, v[0], v[1])
			}
		}
	}

	// At 40% HP the Normal Attacks are not enhanced, but Luster and the Charged Attack keep their C2 ratios.
	w.a4Stack = 5
	w.SetHPByRatio(0.4)
	e.AddStatus(reactable.StellarConductRadianceKey, 600, true)
	if na, ca, luster := w.c2RevelationNAMult(), w.c2RevelationCAMult(), w.c2RevelationSSCMult(); na != 0 || ca != 0.3 || luster != 0.5 {
		t.Errorf("40%% HP: normal %v charged %v Luster %v, want 0, 0.3, 0.5", na, ca, luster)
	}

	// C6: the icicle deals 20% of its parent, for every Luster.
	w.Base.Cons = 6
	ai, snap, ap := info.AttackInfo{ActorIndex: idx, Mult: 1}, info.Snapshot{}, info.AttackPattern(combat.NewSingleTargetHit(e.Key()))
	w.c6OnStellarCA(&ai, &snap, &ap)
	if math.Abs(ai.Mult-0.2) > 1e-9 {
		t.Errorf("Luster icicle at 40%% HP: %v of the hit, want 0.2", ai.Mult)
	}
}
