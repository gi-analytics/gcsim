package faruzan

import (
	"testing"

	_ "github.com/genshinsim/gcsim/internal/characters/rosaria"
	_ "github.com/genshinsim/gcsim/internal/weapons/bow/huntersbow"
	_ "github.com/genshinsim/gcsim/internal/weapons/spear/deathmatch"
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

// team: Faruzan C6 and Rosaria, the enemy 2.4m in front of the player.
func team(t *testing.T) (*core.Core, *char, int, *enemy.Enemy, func(int)) {
	t.Helper()
	c, _ := core.New(core.Opt{Seed: 1})
	c.Combat.SetPlayer(avatar.New(c, info.Point{}, 1))
	e := enemy.New(c, info.EnemyProfile{Level: 100, Resist: make(map[attributes.Element]float64), Pos: info.Coord{Y: 2.4, R: 2}})
	c.Combat.AddEnemy(e)
	c.Combat.DefaultTarget = e.Key()
	prof := testhelper.DefaultProfile(keys.Faruzan, keys.HuntersBow)
	prof.Base.Cons = 6
	prof.Talents = info.TalentProfile{Attack: 10, Skill: 10, Burst: 10}
	idx, err := c.AddChar(prof)
	if err != nil {
		t.Fatal(err)
	}
	active, err := c.AddChar(testhelper.DefaultProfile(keys.Rosaria, keys.Deathmatch))
	if err != nil {
		t.Fatal(err)
	}
	c.Player.SetActive(idx)
	if err := c.Init(); err != nil {
		t.Fatal(err)
	}
	run := func(frames int) {
		for range frames {
			c.F++
			c.Tick()
		}
	}
	return c, c.Player.ByIndex(idx).Character.(*char), active, e, run
}

func burstFor(t *testing.T, c *core.Core, f *char) {
	t.Helper()
	f.Energy = f.EnergyMax
	if err := c.Player.Exec(action.ActionBurst, keys.Faruzan, nil); err != nil {
		t.Fatal(err)
	}
}

// C6: the active character's damage fires another vortex once every 3s: at 180 frames again, not at 181.
func TestC6Cooldown(t *testing.T) {
	for gap, want := range map[int]int{179: 1, 180: 2} {
		c, f, active, e, run := team(t)
		burstFor(t, c, f)
		c.Player.SetActive(active) // off the field her own Burst hit fires no vortex
		run(120)
		n := 0
		c.Events.Subscribe(event.OnEnemyDamage, func(args ...any) {
			if args[1].(*info.AttackEvent).Info.Abil == VortexAbilName {
				n++
			}
		}, "faruzan-test")
		hit := &info.AttackEvent{Info: info.AttackInfo{ActorIndex: active, AttackTag: attacks.AttackTagNormal, Element: attributes.Physical}}
		c.Events.Emit(event.OnEnemyDamage, e, hit, 1.0, false)
		run(gap)
		c.Events.Emit(event.OnEnemyDamage, e, hit, 1.0, false)
		run(40)
		if n != want {
			t.Errorf("hits %d frames apart: %d vortices, want %d", gap, n, want)
		}
	}
}

// A4: every buffed character has a cooldown of their own, over after exactly 0.8s.
func TestA4CooldownPerCharacter(t *testing.T) {
	c, f, active, e, run := team(t)
	burstFor(t, c, f)
	c.Player.SetActive(active)
	run(120) // the Burst hit took Faruzan's own bonus at 54f
	flat := func(who int) float64 {
		hit := &info.AttackEvent{Info: info.AttackInfo{ActorIndex: who, AttackTag: attacks.AttackTagElementalArt, Element: attributes.Anemo}}
		c.Events.Emit(event.OnEnemyHit, e, hit)
		return hit.Info.FlatDmg
	}
	if flat(f.Index()) == 0 || flat(active) == 0 {
		t.Error("two characters hitting on the same frame must both get Hurricane Guard")
	}
	run(47)
	if flat(active) != 0 {
		t.Error("Hurricane Guard again after 47f")
	}
	run(1)
	if flat(active) == 0 {
		t.Error("no Hurricane Guard after 48f")
	}
}

// Every pulse lowers the Anemo RES of an enemy fought inside the path, so the 4s shred never lapses during the Burst.
func TestShredLastsTheBurst(t *testing.T) {
	c, f, _, e, run := team(t)
	burstFor(t, c, f)
	run(60)
	for i := 60; i < 43+745+360; i++ {
		if !e.ResistModIsActive(burstShredKey) {
			t.Fatalf("no Anemo RES reduction %df after the cast", i)
		}
		run(1)
	}
}
