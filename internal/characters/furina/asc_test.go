package furina

import (
	"testing"

	"github.com/genshinsim/gcsim/pkg/avatar"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/testhelper"
)

func init() { testhelper.RegisterTestWeapon() }

// Endless Waltz heals every 2s until 4.2s after the last overheal.
func TestEndlessWaltzDuration(t *testing.T) {
	cases := []struct {
		name   string
		second int // frames from the first overheal to the second, 0 = none
		heals  int
	}{
		{"one overheal", 0, 2},
		{"another at 100f, over at 352f", 100, 2},
		{"another at 110f, over at 362f", 110, 3},
	}
	for _, tc := range cases {
		c, err := core.New(core.Opt{Seed: 1})
		if err != nil {
			t.Fatal(err)
		}
		c.Combat.SetPlayer(avatar.New(c, info.Point{}, 1))
		e := enemy.New(c, info.EnemyProfile{Level: 100, Resist: make(map[attributes.Element]float64), Pos: info.Coord{R: 1}})
		c.Combat.AddEnemy(e)
		c.Combat.DefaultTarget = e.Key()
		me, err := c.AddChar(testhelper.DefaultProfile(keys.Furina, testhelper.TestWeaponKey))
		if err != nil {
			t.Fatal(err)
		}
		c.Player.SetActive(me)
		if err := c.Init(); err != nil {
			t.Fatal(err)
		}
		heals := 0
		c.Events.Subscribe(event.OnHeal, func(args ...any) {
			if hi := args[0].(*info.HealInfo); hi.Message == "Endless Waltz" {
				heals++
			}
		}, "count-waltz")
		// a teammate's heal at full HP
		overheal := func() {
			c.Player.Heal(info.HealInfo{Caller: me + 1, Target: me, Message: "teammate", Src: 1000})
		}
		overheal()
		for f := 1; f <= 600; f++ {
			c.F++
			c.Tick()
			if f == tc.second {
				overheal()
			}
		}
		if heals != tc.heals {
			t.Errorf("%s: %v heals, want %v", tc.name, heals, tc.heals)
		}
	}
}
