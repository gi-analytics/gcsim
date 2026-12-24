package alyosha

import (
	"testing"

	_ "github.com/genshinsim/gcsim/internal/characters/furina"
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

// C4 heals the member with the lowest HP%. Members at the same HP% are a tie, which Alyosha keeps,
// also when rounding makes one ratio smaller in its last digit.
func TestC4HealsLowestHP(t *testing.T) {
	cases := []struct {
		name     string
		mate, me float64
		healsMe  bool
	}{
		{"teammate lower", 0.86, 0.868, false},
		{"Alyosha lower", 0.868, 0.86, true},
		{"equal", 0.868, 0.868, true},
		{"equal but for rounding", 0.868, 0.868 + 3e-16, true},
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
		mate, err := c.AddChar(testhelper.DefaultProfile(keys.Furina, testhelper.TestWeaponKey))
		if err != nil {
			t.Fatal(err)
		}
		p := testhelper.DefaultProfile(keys.Alyosha, testhelper.TestWeaponKey)
		p.Base.Cons = 4
		me, err := c.AddChar(p)
		if err != nil {
			t.Fatal(err)
		}
		c.Player.SetActive(me)
		if err := c.Init(); err != nil {
			t.Fatal(err)
		}
		healed := -1
		c.Events.Subscribe(event.OnHeal, func(args ...any) {
			if hi := args[0].(*info.HealInfo); hi.Message == "Alyosha (C4)" {
				healed = args[1].(int)
			}
		}, "c4-target")
		c.Player.ByIndex(mate).SetHPByRatio(tc.mate)
		c.Player.ByIndex(me).SetHPByRatio(tc.me)
		c.Player.ByIndex(me).Character.(*char).c4OnTugarin()
		want := mate
		if tc.healsMe {
			want = me
		}
		if healed != want {
			t.Errorf("%s: healed member %v, want %v", tc.name, healed, want)
		}
	}
}
