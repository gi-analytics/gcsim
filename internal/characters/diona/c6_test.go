package diona

import (
	"testing"

	_ "github.com/genshinsim/gcsim/internal/weapons/bow/huntersbow"
	"github.com/genshinsim/gcsim/pkg/avatar"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/testhelper"
)

// C6 gives 200 EM above 50% HP and a 30% healing bonus at or below it, and changes over with the HP, also between two field checks.
func TestC6FollowsHP(t *testing.T) {
	c, _ := core.New(core.Opt{Seed: 1})
	c.Combat.SetPlayer(avatar.New(c, info.Point{}, 1))
	e := enemy.New(c, info.EnemyProfile{Level: 100, Resist: make(map[attributes.Element]float64), Pos: info.Coord{R: 1}})
	c.Combat.AddEnemy(e)
	c.Combat.DefaultTarget = e.Key()
	p := testhelper.DefaultProfile(keys.Diona, keys.HuntersBow)
	p.Base.Cons = 6
	idx, err := c.AddChar(p)
	if err != nil {
		t.Fatal(err)
	}
	c.Player.SetActive(idx)
	if err := c.Init(); err != nil {
		t.Fatal(err)
	}
	me := c.Player.ByIndex(idx)
	base := me.Stat(attributes.EM)
	check := func(name string, hp, em, bonus float64) {
		me.SetHPByRatio(hp)
		if got := me.Stat(attributes.EM) - base; got != em {
			t.Errorf("%s: EM +%v, want +%v", name, got, em)
		}
		if got := me.HealBonus(); got != bonus {
			t.Errorf("%s: healing bonus %v, want %v", name, got, bonus)
		}
	}
	me.SetHPByRatio(0.4)
	me.Energy = me.EnergyMax
	if err := c.Player.Exec(action.ActionBurst, keys.Diona, nil); err != nil {
		t.Fatal(err)
	}
	check("before the field", 0.4, 0, 0)
	for range burstStart + 35 {
		c.F++
		c.Tick()
	}
	check("low at the field check", 0.4, 0, 0.3)
	check("raised after it", 0.8, 200, 0)
	check("exactly half", 0.5, 0, 0.3)
}
