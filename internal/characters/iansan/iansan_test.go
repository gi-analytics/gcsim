package iansan

import (
	"math"
	"testing"

	_ "github.com/genshinsim/gcsim/internal/characters/fischl"
	_ "github.com/genshinsim/gcsim/internal/characters/varesa"
	_ "github.com/genshinsim/gcsim/internal/weapons/sword/dullblade"
	"github.com/genshinsim/gcsim/pkg/avatar"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/testhelper"
)

const (
	ian  = 0
	var_ = 1
	fis  = 2
)

// Team Iansan (cons), Varesa C0, Fischl C0; Iansan starts active.
func setup(t *testing.T, cons int) (*core.Core, *char) {
	t.Helper()
	c, _ := core.New(core.Opt{Seed: 1, Debug: false})
	c.Combat.SetPlayer(avatar.New(c, info.Point{}, 1))
	e := enemy.New(c, info.EnemyProfile{Level: 100, Resist: make(map[attributes.Element]float64), Pos: info.Coord{R: 1}})
	c.Combat.AddEnemy(e)
	for i, k := range []keys.Char{keys.Iansan, keys.Varesa, keys.Fischl} {
		prof := testhelper.DefaultProfile(k, keys.DullBlade)
		prof.Base.Level, prof.Base.MaxLevel, prof.Base.Ascension = 90, 90, 6
		if i == ian {
			prof.Base.Cons = cons
		}
		prof.Talents = info.TalentProfile{Attack: 10, Skill: 10, Burst: 10}
		if _, err := c.AddChar(prof); err != nil {
			t.Fatal(err)
		}
	}
	c.Player.SetActive(ian)
	if err := c.Init(); err != nil {
		t.Fatal(err)
	}
	c.Combat.DefaultTarget = e.Key()
	return c, c.Player.ByIndex(ian).Character.(*char)
}

func run(c *core.Core, frames int) {
	for range frames {
		c.F++
		c.Tick()
	}
}

func exec(t *testing.T, c *core.Core, a action.Action, p map[string]int) {
	t.Helper()
	for i := 0; ; i++ {
		if c.Player.ReadyCheck(a, keys.Iansan, p) == nil {
			break
		}
		if i > 3000 {
			t.Fatalf("%v never ready", a)
		}
		run(c, 1)
	}
	if err := c.Player.Exec(a, keys.Iansan, p); err != nil {
		t.Fatal(err)
	}
}

// Q (with full energy) and run past its animation.
func castQ(t *testing.T, c *core.Core, ia *char, p map[string]int) int {
	t.Helper()
	c.Player.SetActive(ian)
	ia.Energy = ia.EnergyMax
	exec(t, c, action.ActionBurst, p)
	f := c.F
	run(c, 45)
	return f
}

func dmgP(c *core.Core, idx int) float64 {
	a := &info.AttackEvent{Info: info.AttackInfo{ActorIndex: idx, AttackTag: attacks.AttackTagNormal}}
	c.Player.ByIndex(idx).ApplyAttackMods(a, nil)
	return a.Snapshot.Stats[attributes.DmgP]
}

func near(a, b float64) bool { return math.Abs(a-b) < 1e-9*math.Max(1, math.Abs(b)) }

// Fixes 1 and 2. E then Q, Iansan off-field: the 16s Blessing timer runs out mid-Burst, the Blessing and the Burst both
// last to the Burst's end, and her points do not drain off-field (no C1 progress).
func TestBlessingKeptOffFieldThroughBurst(t *testing.T) {
	c, ia := setup(t, 1)
	exec(t, c, action.ActionSkill, nil)
	eF := c.F
	run(c, 300) // on-field drain before the Burst
	castQ(t, c, ia, nil)
	c.Player.SetActive(var_)
	ia.DeleteStatus(c1ICDKey) // C1 fired on-field before the Burst; clear its ICD to watch progress
	ia.c1Points = 0
	run(c, 6)
	pts, c1 := ia.nightsoulState.Points(), ia.c1Points
	burstEnd := ia.StatusExpiry(burstStatus)
	if burstEnd <= eF+3+16*60 {
		t.Fatalf("setup: Burst ends %d, before the Blessing timer %d", burstEnd, eF+3+16*60)
	}
	run(c, eF+3+16*60+30-c.F)
	if !ia.nightsoulState.HasBlessing() || !ia.StatusIsActive(burstStatus) {
		t.Fatalf("after the 16s timer: blessing %v burst %v, want both", ia.nightsoulState.HasBlessing(), ia.StatusIsActive(burstStatus))
	}
	if ia.nightsoulState.Points() != pts || ia.c1Points != c1 {
		t.Errorf("off-field points %v -> %v, C1 progress %v -> %v; want unchanged", pts, ia.nightsoulState.Points(), c1, ia.c1Points)
	}
	run(c, burstEnd-c.F-2)
	if !ia.nightsoulState.HasBlessing() {
		t.Errorf("Blessing ended before the Burst")
	}
	run(c, 4)
	if ia.nightsoulState.HasBlessing() || ia.StatusIsActive(burstStatus) {
		t.Errorf("Blessing %v / Burst %v after the Burst's end", ia.nightsoulState.HasBlessing(), ia.StatusIsActive(burstStatus))
	}
}

// Fix 2, on-field: during the Burst she drains 0.6 per 0.1s and that counts for C1.
func TestOnFieldDrainDuringBurst(t *testing.T) {
	c, ia := setup(t, 1)
	exec(t, c, action.ActionSkill, nil)
	run(c, 60)
	castQ(t, c, ia, nil)
	ia.DeleteStatus(c1ICDKey)
	ia.c1Points = 0
	pts, c1 := ia.nightsoulState.Points(), ia.c1Points
	run(c, 30) // 5 ticks, before the next 1s restore could add points (none at C1 without Precise Movement)
	if !near(pts-ia.nightsoulState.Points(), 3) || !near(ia.c1Points-c1, 3) {
		t.Errorf("on-field 30f: drained %v, C1 %v; want 3 and 3", pts-ia.nightsoulState.Points(), ia.c1Points-c1)
	}
}

// Fix 3. C2 Precise Movement (from the Burst): +30% ATK only on the active non-Iansan character.
func TestC2ActiveOnly(t *testing.T) {
	c, ia := setup(t, 2)
	base := []float64{0, c.Player.ByIndex(var_).Stat(attributes.ATKP), c.Player.ByIndex(fis).Stat(attributes.ATKP)}
	castQ(t, c, ia, nil)
	if got := c.Player.ByIndex(var_).Stat(attributes.ATKP) - base[var_]; got != 0 {
		t.Errorf("Iansan active: Varesa +%v ATK%%, want 0", got)
	}
	c.Player.SetActive(var_)
	if got := c.Player.ByIndex(var_).Stat(attributes.ATKP) - base[var_]; !near(got, 0.3) {
		t.Errorf("Varesa active: +%v ATK%%, want 0.3", got)
	}
	if got := c.Player.ByIndex(fis).Stat(attributes.ATKP) - base[fis]; got != 0 {
		t.Errorf("Fischl off-field: +%v ATK%%, want 0", got)
	}
	c.Player.SetActive(fis)
	if got := c.Player.ByIndex(fis).Stat(attributes.ATKP) - base[fis]; !near(got, 0.3) {
		t.Errorf("Fischl active: +%v ATK%%, want 0.3", got)
	}
}

// Fix 4. C6 overflow: +25% DMG for 3s to whoever is active at each moment.
func TestC6FollowsActive(t *testing.T) {
	c, ia := setup(t, 6)
	c.Player.SetActive(var_)
	ia.c6OnOverflow()
	if dmgP(c, var_) != 0.25 || dmgP(c, fis) != 0 || dmgP(c, ian) != 0 {
		t.Errorf("Varesa active: Varesa %v Fischl %v Iansan %v; want 0.25/0/0", dmgP(c, var_), dmgP(c, fis), dmgP(c, ian))
	}
	run(c, 90)
	c.Player.SetActive(fis)
	if dmgP(c, fis) != 0.25 || dmgP(c, var_) != 0 {
		t.Errorf("after swap to Fischl: Fischl %v Varesa %v; want 0.25/0", dmgP(c, fis), dmgP(c, var_))
	}
	run(c, 91)
	if dmgP(c, fis) != 0 {
		t.Errorf("after 3s: Fischl %v, want 0", dmgP(c, fis))
	}
}

// Part B. burst[varesa_full=1]: after the Burst expires, active Varesa keeps the high-point Scale (27% of Iansan's
// non-converted ATK incl. Precise Movement's 20%, capped at the talent cap), C2's 30% ATK and C6's 25% DMG; Fischl gets
// none; a later Burst without the param turns it off.
func TestVaresaFull(t *testing.T) {
	c, ia := setup(t, 6)
	v := c.Player.ByIndex(var_)
	c.Player.SetActive(var_)
	atk0, atkp0, dmg0 := v.Stat(attributes.ATK), v.Stat(attributes.ATKP), dmgP(c, var_)
	if maxATK[ia.TalentLvlBurst()] != 810 {
		t.Fatalf("C6 TL10 (13) cap %v, want 810", maxATK[ia.TalentLvlBurst()])
	}
	castQ(t, c, ia, map[string]int{"varesa_full": 1})
	c.Player.SetActive(var_)
	run(c, 22*60)
	if ia.StatusIsActive(burstStatus) || ia.StatModIsActive(a1Key) {
		t.Fatal("setup: Burst or Precise Movement still active")
	}
	b := ia.BaseStats
	want := min((b[attributes.BaseATK]*(1+b[attributes.ATKP]+0.2)+b[attributes.ATK])*highATK, 810)
	if got := v.Stat(attributes.ATK) - atk0; !near(got, want) {
		t.Errorf("Scale ATK %v, want %v", got, want)
	}
	if got := v.Stat(attributes.ATKP) - atkp0; !near(got, 0.3) {
		t.Errorf("C2 ATK%% %v, want 0.3", got)
	}
	if got := dmgP(c, var_) - dmg0; got != 0.25 {
		t.Errorf("C6 DMG%% %v, want 0.25", got)
	}
	c.Player.SetActive(fis)
	f := c.Player.ByIndex(fis)
	if f.Stat(attributes.ATK) != f.BaseStats[attributes.ATK] || dmgP(c, fis) != 0 {
		t.Errorf("Fischl active: ATK +%v DMG %v, want 0/0", f.Stat(attributes.ATK)-f.BaseStats[attributes.ATK], dmgP(c, fis))
	}
	flat := ia.BaseStats[attributes.ATK]
	ia.BaseStats[attributes.ATK] = 10000
	c.Player.SetActive(var_)
	if got := v.Stat(attributes.ATK) - atk0; got != 810 {
		t.Errorf("capped Scale %v, want 810", got)
	}
	ia.BaseStats[attributes.ATK] = flat
	castQ(t, c, ia, nil)
	c.Player.SetActive(var_)
	run(c, 22*60)
	if v.Stat(attributes.ATK) != atk0 || v.Stat(attributes.ATKP) != atkp0 || dmgP(c, var_) != dmg0 {
		t.Errorf("after a Burst without the param: ATK %v ATK%% %v DMG %v, want %v %v %v",
			v.Stat(attributes.ATK), v.Stat(attributes.ATKP), dmgP(c, var_), atk0, atkp0, dmg0)
	}
}
