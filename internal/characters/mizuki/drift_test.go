package mizuki

import (
	"math"
	"slices"
	"testing"

	_ "github.com/genshinsim/gcsim/internal/weapons/catalyst/apprentice"
	"github.com/genshinsim/gcsim/pkg/avatar"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/testhelper"
)

func floating(t *testing.T, cons int) (*core.Core, *char, *enemy.Enemy, func(int)) {
	t.Helper()
	c, _ := core.New(core.Opt{Seed: 1})
	c.Combat.SetPlayer(avatar.New(c, info.Point{}, 1))
	e := enemy.New(c, info.EnemyProfile{Level: 100, Resist: make(map[attributes.Element]float64), Pos: info.Coord{R: 1}})
	c.Combat.AddEnemy(e)
	prof := testhelper.DefaultProfile(keys.YumemizukiMizuki, keys.ApprenticesNotes)
	prof.Talents = info.TalentProfile{Attack: 10, Skill: 10, Burst: 10}
	prof.Base.Cons = cons
	idx, err := c.AddChar(prof)
	if err != nil {
		t.Fatal(err)
	}
	c.Player.SetActive(idx)
	if err := c.Init(); err != nil {
		t.Fatal(err)
	}
	c.Combat.DefaultTarget = e.Key()
	run := func(frames int) {
		for range frames {
			c.F++
			c.Tick()
		}
	}
	return c, c.Player.ByIndex(idx).Character.(*char), e, run
}

func press(t *testing.T, c *core.Core) {
	t.Helper()
	if err := c.Player.Exec(action.ActionSkill, keys.YumemizukiMizuki, nil); err != nil {
		t.Fatal(err)
	}
}

// C1 marks the enemy with a cloud launch once its 3.5s are over: the launches at 24f, 249f and 474f of a full float, not
// 4f after the press and every 210f from there.
func TestC1FollowsTheClouds(t *testing.T) {
	c, _, e, run := floating(t, 1)
	press(t, c)
	start := c.F
	var marks []int
	on := false
	for f := 1; f <= 640; f++ {
		run(1)
		if f == 60 || f == 120 {
			c.Events.Emit(event.OnSwirlCryo, e, &info.AttackEvent{Info: info.AttackInfo{ActorIndex: 0}})
		}
		now := e.StatusIsActive(c1Key)
		if now && !on {
			marks = append(marks, c.F-start)
		}
		on = now
	}
	if want := []int{cloudFirstHit, cloudFirstHit + 5*cloudHitInterval, cloudFirstHit + 10*cloudHitInterval}; !slices.Equal(marks, want) {
		t.Errorf("C1 marks at %v, want %v", marks, want)
	}
}

// The Swirl bonus and the party EM outlive Dreamdrifter by 0.7s, also when a second press ends it, but not past the moment she leaves the field.
func TestBuffsOutliveTheDrift(t *testing.T) {
	c, ch, _, run := floating(t, 0)
	bonus := func() float64 { return ch.ReactBonus(info.AttackInfo{AttackTag: attacks.AttackTagSwirlCryo}) }
	em := func() float64 { return ch.Stat(attributes.EM) - ch.NonExtraStat(attributes.EM) }
	if bonus() != 0 {
		t.Fatal("Swirl bonus before the Skill")
	}
	press(t, c)
	run(60)
	during, share := bonus(), em()
	if during <= 0 || share <= 0 {
		t.Fatalf("no bonus during the drift: %v %v", during, share)
	}
	press(t, c) // ends the drift
	run(41)
	if math.Abs(em()-share) > 1e-9 || math.Abs(bonus()-during) > 1e-9 {
		t.Errorf("41f after the drift: party EM %v, Swirl bonus %v; during it %v and %v", em(), bonus(), share, during)
	}
	run(1)
	if em() != 0 || bonus() != 0 {
		t.Errorf("42f after the drift: party EM %v, Swirl bonus %v, want none", em(), bonus())
	}
	run(skillCd) // the next float
	press(t, c)
	run(60)
	press(t, c)
	run(10)
	c.Events.Emit(event.OnCharacterSwap, ch.Index(), 1) // she leaves 10f after the end
	if em() != 0 || bonus() != 0 {
		t.Errorf("after leaving the field: party EM %v, Swirl bonus %v, want none", em(), bonus())
	}
}

// A4 answers direct Pyro, Hydro, Cryo and Electro hits of the others. A Physical or a reaction hit neither gives the EM nor
// starts the 0.3s cooldown.
func TestA4OnlyElementalHits(t *testing.T) {
	c, ch, e, run := floating(t, 0)
	press(t, c)
	run(30)
	hit := func(ele attributes.Element, tag attacks.AttackTag) {
		c.Events.Emit(event.OnEnemyHit, e, &info.AttackEvent{Info: info.AttackInfo{ActorIndex: 3, Element: ele, AttackTag: tag}})
	}
	hit(attributes.Physical, attacks.AttackTagNormal)
	hit(attributes.Cryo, attacks.AttackTagSwirlCryo)
	if ch.StatusIsActive(a4ICDKey) || ch.StatModIsActive(a4Key) {
		t.Fatal("A4 answered a Physical or a Swirl hit")
	}
	hit(attributes.Cryo, attacks.AttackTagElementalArt)
	if !ch.StatModIsActive(a4Key) {
		t.Error("A4 did not answer a Cryo Skill hit")
	}
	run(18)
	if ch.StatusIsActive(a4ICDKey) {
		t.Error("the 0.3s cooldown is still on after 18f")
	}
}

// Dreamdrifter holds her attacks for 5s, 300 frames, and not for the frame after them.
func TestAttackWhenTheDriftEnds(t *testing.T) {
	c, ch, _, run := floating(t, 0)
	press(t, c)
	run(dreamDrifterBaseDuration - 1)
	if ok, _ := ch.ActionReady(action.ActionAttack, nil); ok {
		t.Error("she can attack during Dreamdrifter")
	}
	run(1)
	if ok, _ := ch.ActionReady(action.ActionAttack, nil); !ok {
		t.Error("she cannot attack 300f after the Skill")
	}
}
