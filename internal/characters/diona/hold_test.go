package diona

import (
	"slices"
	"testing"

	_ "github.com/genshinsim/gcsim/internal/characters/xiangling"
	_ "github.com/genshinsim/gcsim/internal/weapons/bow/huntersbow"
	_ "github.com/genshinsim/gcsim/internal/weapons/spear/deathmatch"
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

// A held Skill lets Diona leave the field 23f after the press; the five paws still fly, three of them 0.05s behind the other two.
func TestHoldSwapsBeforeThePaws(t *testing.T) {
	c, _ := core.New(core.Opt{Seed: 1})
	c.Combat.SetPlayer(avatar.New(c, info.Point{}, 1))
	e := enemy.New(c, info.EnemyProfile{Level: 100, Resist: make(map[attributes.Element]float64), Pos: info.Coord{R: 1}})
	c.Combat.AddEnemy(e)
	c.Combat.DefaultTarget = e.Key()
	idx, err := c.AddChar(testhelper.DefaultProfile(keys.Diona, keys.HuntersBow))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := c.AddChar(testhelper.DefaultProfile(keys.Xiangling, keys.Deathmatch)); err != nil {
		t.Fatal(err)
	}
	c.Player.SetActive(idx)
	if err := c.Init(); err != nil {
		t.Fatal(err)
	}
	start, paws := c.F, []int{}
	c.Events.Subscribe(event.OnEnemyDamage, func(args ...any) {
		if args[1].(*info.AttackEvent).Info.Abil == "Icy Paw" {
			paws = append(paws, c.F-start)
		}
	}, "diona-test")
	run := func(frames int) {
		for range frames {
			c.F++
			c.Tick()
		}
	}
	if err := c.Player.Exec(action.ActionSkill, keys.Diona, map[string]int{"hold": 1}); err != nil {
		t.Fatal(err)
	}
	run(22)
	if err := c.Player.ReadyCheck(action.ActionSwap, keys.Xiangling, nil); err == nil {
		t.Error("swap possible 22f after the press")
	}
	run(1)
	if err := c.Player.ReadyCheck(action.ActionSwap, keys.Xiangling, nil); err != nil {
		t.Errorf("no swap 23f after the press: %v", err)
	}
	if err := c.Player.Exec(action.ActionSwap, keys.Xiangling, nil); err != nil {
		t.Fatal(err)
	}
	run(120)
	if want := []int{41, 41, 44, 44, 44}; !slices.Equal(paws, want) {
		t.Errorf("paws hit %v frames after the press, want %v", paws, want)
	}
}
