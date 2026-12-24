package vodyanitsa

import (
	"math"
	"testing"

	_ "github.com/genshinsim/gcsim/internal/weapons/catalyst/apprentice"
	"github.com/genshinsim/gcsim/pkg/avatar"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/testhelper"
)

func setup(t *testing.T, cons int) (*core.Core, *char) {
	t.Helper()
	c, _ := core.New(core.Opt{Seed: 1, Debug: false})
	c.Combat.SetPlayer(avatar.New(c, info.Point{}, 1))
	e := enemy.New(c, info.EnemyProfile{Level: 100, Resist: make(map[attributes.Element]float64), Pos: info.Coord{R: 1}})
	c.Combat.AddEnemy(e)
	prof := testhelper.DefaultProfile(keys.Vodyanitsa, keys.ApprenticesNotes)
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

func near(a, b float64) bool { return math.Abs(a-b) < 1e-6*math.Max(1, math.Abs(b)) }

// TL10 rows (Nanoka): Skill / Horn 5.89% Max HP, heal 593 + 5.04% Max HP, Burst 82.22% Max HP, Song bonus 86.4%.
func TestTalentRows(t *testing.T) {
	for _, r := range []struct {
		name string
		got  float64
		want float64
	}{{"skill", skill[9], 0.0589}, {"horn", horn[9], 0.0589}, {"healFlat", healFlat[9], 593}, {"healHP", healHP[9], 0.0504}, {"burst", burst[9], 0.8222}, {"songBonus", songBonus[9], 0.864}} {
		if math.Abs(r.got-r.want) > 5e-4*math.Max(1, r.want) {
			t.Errorf("%s TL10 = %v, want %v", r.name, r.got, r.want)
		}
	}
}

// Cast hit at 37f, Horns at 225f + 180f x k (5 in a 16s Song), 10 heals of 593 + 5.04% Max HP.
func TestSongSchedule(t *testing.T) {
	c, v := setup(t, 0)
	var horns []int
	cast := -1
	c.Events.Subscribe(event.OnEnemyDamage, func(args ...any) {
		atk := args[1].(*info.AttackEvent)
		switch atk.Info.Abil {
		case "Horn of Spring's Call":
			horns = append(horns, c.F)
		case "Rechitativ: Sonorous Dawn":
			cast = c.F
		}
	}, "test")
	heals := 0
	var healSrc float64
	c.Events.Subscribe(event.OnHeal, func(args ...any) {
		hi := args[0].(*info.HealInfo)
		if hi.Caller == v.Index() {
			heals++
			healSrc = hi.Src
		}
	}, "test")
	start := c.F
	if err := c.Player.Exec(action.ActionSkill, keys.Vodyanitsa, nil); err != nil {
		t.Fatal(err)
	}
	run(c, 20*60)
	if cast-start != castHit {
		t.Errorf("cast hit at %d, want %d", cast-start, castHit)
	}
	if len(horns) != 5 {
		t.Fatalf("%d Horns, want 5", len(horns))
	}
	for k, f := range horns {
		if f-start != firstHorn+k*hornInterval {
			t.Errorf("Horn %d at %d, want %d", k+1, f-start, firstHorn+k*hornInterval)
		}
	}
	if heals != 10 {
		t.Errorf("%d heals, want 10", heals)
	}
	if want := healFlat[9] + healHP[9]*v.MaxHP(); !near(healSrc, want) {
		t.Errorf("heal %v, want %v", healSrc, want)
	}
}

// The cast and the Horns share one element cooldown (3 hits / 2.5s): a recast that lands 1s after a Horn applies no Hydro.
func TestSharedElementCooldown(t *testing.T) {
	c, v := setup(t, 0)
	var applied []float64
	c.Events.Subscribe(event.OnEnemyDamage, func(args ...any) {
		atk := args[1].(*info.AttackEvent)
		applied = append(applied, float64(atk.Info.Durability))
	}, "test")
	if _, err := v.Skill(nil); err != nil {
		t.Fatal(err)
	}
	run(c, firstHorn+60-castHit)
	v.ResetActionCooldown(action.ActionSkill)
	if _, err := v.Skill(nil); err != nil {
		t.Fatal(err)
	}
	run(c, castHit)
	if len(applied) != 3 || applied[0] == 0 || applied[1] == 0 || applied[2] != 0 {
		t.Errorf("Hydro applied %v by cast, Horn, recast; want both of the first two and none by the recast", applied)
	}
}

// A4: +140 per 1000 Max HP above 40000 (max 3500), +260 for Stellar Swirl (max 6500); linear, not floored.
func TestA4Flat(t *testing.T) {
	for _, r := range []struct{ hp, step, limit, want float64 }{
		{38000, a4FlatStep, a4FlatCap, 0},
		{50500, a4FlatStep, a4FlatCap, 1470},
		{50500, a4SSWStep, a4SSWCap, 2730},
		{70000, a4FlatStep, a4FlatCap, 3500},
		{70000, a4SSWStep, a4SSWCap, 6500},
	} {
		if got := a4Flat(r.hp, r.step, r.limit); !near(got, r.want) {
			t.Errorf("a4Flat(%v, %v) = %v, want %v", r.hp, r.step, got, r.want)
		}
	}
}

// C2 lengthens the Song to 25s: 8 Horns.
func TestC2Horns(t *testing.T) {
	c, _ := setup(t, 2)
	horns := 0
	c.Events.Subscribe(event.OnEnemyDamage, func(args ...any) {
		if args[1].(*info.AttackEvent).Info.Abil == "Horn of Spring's Call" {
			horns++
		}
	}, "test")
	if err := c.Player.Exec(action.ActionSkill, keys.Vodyanitsa, nil); err != nil {
		t.Fatal(err)
	}
	run(c, 30*60)
	if horns != 8 {
		t.Errorf("%d Horns, want 8", horns)
	}
}
