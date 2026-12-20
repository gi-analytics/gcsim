package valeriy

import (
	"math"
	"testing"

	_ "github.com/genshinsim/gcsim/internal/weapons/sword/dullblade"
	"github.com/genshinsim/gcsim/pkg/avatar"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/core/player/shield"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/testhelper"
)

func setup(t *testing.T, cons int) (*core.Core, *char) {
	t.Helper()
	c, _ := core.New(core.Opt{Seed: 1, Debug: false})
	c.Combat.SetPlayer(avatar.New(c, info.Point{}, 1))
	e := enemy.New(c, info.EnemyProfile{Level: 100, Resist: make(map[attributes.Element]float64), Pos: info.Coord{R: 1}})
	c.Combat.AddEnemy(e)
	prof := testhelper.DefaultProfile(keys.Valeriy, keys.DullBlade)
	prof.Base.Cons = cons
	prof.Talents = info.TalentProfile{Attack: 10, Skill: 10, Burst: 10}
	idx, err := c.AddChar(prof)
	if err != nil {
		t.Fatal(err)
	}
	c.Player.SetActive(idx)
	if err := c.Init(); err != nil {
		t.Fatal(err)
	}
	c.Combat.DefaultTarget = e.Key()
	return c, c.Player.ByIndex(idx).Character.(*char)
}

func run(c *core.Core, frames int) {
	for range frames {
		c.F++
		c.Tick()
	}
}

func exec(t *testing.T, c *core.Core, a action.Action) {
	t.Helper()
	for i := 0; ; i++ {
		if c.Player.ReadyCheck(a, keys.Valeriy, nil) == nil {
			break
		}
		if i > 2000 {
			t.Fatalf("%v never ready", a)
		}
		run(c, 1)
	}
	if err := c.Player.Exec(a, keys.Valeriy, nil); err != nil {
		t.Fatal(err)
	}
}

func near(a, b float64) bool { return math.Abs(a-b) < 1e-6*math.Max(1, math.Abs(b)) }

// TL10 rows (Nanoka): Skill 298.8%, shield 376.01% ATK + 2881, Directive 43.78%, shell 56.74%, at their displayed precision.
func TestTalentRows(t *testing.T) {
	for _, r := range []struct {
		name string
		got  float64
		want float64
	}{{"skill", skill[9], 2.988}, {"shieldATK", shieldATK[9], 3.7601}, {"shieldFlat", shieldFlat[9], 2881}, {"directive", directiveElectro[9], 0.4378}, {"shell", shell[9], 0.5674}, {"mortar", mortar[9], 4.1256}} {
		tol := 0.00005
		if r.name == "shieldFlat" {
			tol = 0.5
		}
		if math.Abs(r.got-r.want) > tol {
			t.Errorf("%s TL10 = %v, want %v", r.name, r.got, r.want)
		}
	}
}

// The shield is ATK x 376.01% + 2881 at TL10, and the Skill gives 40 Momentum.
func TestSkillShield(t *testing.T) {
	c, v := setup(t, 0)
	exec(t, c, action.ActionSkill)
	run(c, skillHitmark+1)
	s := c.Player.Shields.Get(shield.ValeriySkill)
	if s == nil {
		t.Fatal("no shield")
	}
	want := shieldATK[9]*v.TotalAtk() + shieldFlat[9]
	if !near(s.CurrentHP(), want) {
		t.Errorf("shield %v, want %v", s.CurrentHP(), want)
	}
	if v.momentum != 40 {
		t.Errorf("momentum %v, want 40", v.momentum)
	}
}

// After a Mortar that consumed 40 Momentum, the next Skill hit carries (43.78% + A4 0.3% x 40) of his ATK as flat DMG.
func TestDirectiveFlat(t *testing.T) {
	c, v := setup(t, 0)
	var flats []float64
	c.Events.Subscribe(event.OnEnemyDamage, func(args ...any) {
		atk := args[1].(*info.AttackEvent)
		if atk.Info.Abil == "Active Defense: Bastion Charge" {
			flats = append(flats, atk.Info.FlatDmg)
		}
	}, "test")
	exec(t, c, action.ActionSkill)
	run(c, skillLength)
	exec(t, c, action.ActionCharge)
	run(c, mortarLength)
	if v.stacks != directiveStacks || v.directiveConsumed != 40 || v.momentum != 0 {
		t.Fatalf("after Mortar: stacks %v consumed %v momentum %v", v.stacks, v.directiveConsumed, v.momentum)
	}
	exec(t, c, action.ActionSkill)
	run(c, skillHitmark+2)
	if len(flats) != 2 {
		t.Fatalf("%d Skill hits", len(flats))
	}
	want := (directiveElectro[9] + 0.003*40) * v.TotalAtk()
	if flats[0] != 0 || !near(flats[1], want) {
		t.Errorf("flats %v, want [0 %v]", flats, want)
	}
	if v.stacks != directiveStacks-1 {
		t.Errorf("stacks %v", v.stacks)
	}
}

// One Burst: 11 targeted shells and 10 random-point shells.
func TestShellCount(t *testing.T) {
	c, _ := setup(t, 0)
	c.Player.ByIndex(0).AddEnergy("test", 60)
	targeted, random := 0, 0
	first := -1
	c.Events.Subscribe(event.OnEnemyDamage, func(args ...any) {
		atk := args[1].(*info.AttackEvent)
		switch atk.Info.Abil {
		case shellAbil:
			targeted++
			if first < 0 {
				first = c.F
			}
		case shellAbil + " (random point, expected)":
			random++
		}
	}, "test")
	start := c.F
	exec(t, c, action.ActionBurst)
	run(c, 20*60)
	if targeted != 11 || random != 10 {
		t.Errorf("shells %d targeted / %d random, want 11 / 10", targeted, random)
	}
	if first-start != 119 {
		t.Errorf("first shell at %d, want 119", first-start)
	}
}

// C1: a Mortar consuming 130 Momentum restores 6 + 1.5 x 6 = 15 Energy.
func TestC1Energy(t *testing.T) {
	_, v := setup(t, 4)
	v.Energy = 0
	before := v.Energy
	v.c1(130)
	if !near(v.Energy-before, 15) {
		t.Errorf("C1 energy %v, want 15", v.Energy-before)
	}
}
