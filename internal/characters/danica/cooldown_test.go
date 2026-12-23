package danica

import (
	"testing"

	_ "github.com/genshinsim/gcsim/internal/characters/xiangling"
	_ "github.com/genshinsim/gcsim/internal/weapons/spear/deathmatch"
	"github.com/genshinsim/gcsim/pkg/avatar"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/testhelper"
)

func init() { testhelper.RegisterTestWeapon() }

// coordinatedHits counts the Anchor's coordinated attacks for two Cryo hits of the active character `gap` frames apart.
func coordinatedHits(t *testing.T, gap int) int {
	t.Helper()
	c, _ := core.New(core.Opt{Seed: 1})
	c.Combat.SetPlayer(avatar.New(c, info.Point{}, 1))
	e := enemy.New(c, info.EnemyProfile{Level: 100, Resist: make(map[attributes.Element]float64), Pos: info.Coord{R: 1}})
	c.Combat.AddEnemy(e)
	c.Combat.DefaultTarget = e.Key()
	idx, err := c.AddChar(testhelper.DefaultProfile(keys.Danica, testhelper.TestWeaponKey))
	if err != nil {
		t.Fatal(err)
	}
	active, err := c.AddChar(testhelper.DefaultProfile(keys.Xiangling, keys.Deathmatch))
	if err != nil {
		t.Fatal(err)
	}
	c.Player.SetActive(active)
	if err := c.Init(); err != nil {
		t.Fatal(err)
	}
	d := c.Player.ByIndex(idx).Character.(*char)
	d.anchorEnd = c.F + 600
	n := 0
	c.Events.Subscribe(event.OnEnemyDamage, func(args ...any) {
		if args[1].(*info.AttackEvent).Info.Abil == "Storm Anchor Coordinated Attack" {
			n++
		}
	}, "danica-cooldown-test")
	hit := &info.AttackEvent{Info: info.AttackInfo{ActorIndex: active, AttackTag: attacks.AttackTagNormal, Element: attributes.Cryo}}
	run := func(frames int) {
		for range frames {
			c.F++
			c.Tick()
		}
	}
	c.Events.Emit(event.OnEnemyDamage, e, hit, 0.0, false)
	run(gap)
	c.Events.Emit(event.OnEnemyDamage, e, hit, 0.0, false)
	run(30)
	return n
}

// The coordinated attack's 1.5s cooldown is over after exactly 90 frames, not one frame later.
func TestCoordinatedCooldown(t *testing.T) {
	for gap, want := range map[int]int{89: 1, 90: 2} {
		if got := coordinatedHits(t, gap); got != want {
			t.Errorf("hits %d frames apart: %d coordinated attacks, want %d", gap, got, want)
		}
	}
}
