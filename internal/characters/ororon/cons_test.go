package ororon

import (
	"testing"

	_ "github.com/genshinsim/gcsim/internal/weapons/bow/favonius"
	"github.com/genshinsim/gcsim/pkg/avatar"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/testhelper"
)

// C2: 8% Electro DMG Bonus, and 8% more for every opponent the Burst hits, however often it hits them.
func TestC2CountsOpponents(t *testing.T) {
	for enemies, want := range map[int]float64{1: 0.16, 2: 0.24, 5: 0.40, 6: 0.40} {
		c, _ := core.New(core.Opt{Seed: 1})
		c.Combat.SetPlayer(avatar.New(c, info.Point{}, 1))
		for range enemies {
			e := enemy.New(c, info.EnemyProfile{Level: 100, Resist: make(map[attributes.Element]float64), Pos: info.Coord{R: 1}})
			c.Combat.AddEnemy(e)
			c.Combat.DefaultTarget = e.Key()
		}
		p := testhelper.DefaultProfile(keys.Ororon, keys.FavoniusWarbow)
		p.Base.Cons = 2
		idx, err := c.AddChar(p)
		if err != nil {
			t.Fatal(err)
		}
		c.Player.SetActive(idx)
		if err := c.Init(); err != nil {
			t.Fatal(err)
		}
		o := c.Player.ByIndex(idx).Character.(*char)
		o.Energy = o.EnergyMax
		before := o.Stat(attributes.ElectroP)
		if err := c.Player.Exec(action.ActionBurst, keys.Ororon, nil); err != nil {
			t.Fatal(err)
		}
		for range 300 {
			c.F++
			c.Tick()
		}
		if got := o.Stat(attributes.ElectroP) - before; got < want-1e-9 || got > want+1e-9 {
			t.Errorf("%d opponents: +%.0f%% Electro DMG, want +%.0f%%", enemies, got*100, want*100)
		}
	}
}
