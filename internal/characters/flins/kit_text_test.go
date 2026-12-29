package flins

import (
	"testing"

	_ "github.com/genshinsim/gcsim/internal/weapons/spear/beginners"
	"github.com/genshinsim/gcsim/pkg/avatar"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/testhelper"
)

func setup(t *testing.T, cons int) (*core.Core, *char) {
	t.Helper()
	c, _ := core.New(core.Opt{Seed: 1})
	c.Combat.SetPlayer(avatar.New(c, info.Point{}, 1))
	e := enemy.New(c, info.EnemyProfile{Level: 100, Resist: make(map[attributes.Element]float64), Pos: info.Coord{R: 1}})
	c.Combat.AddEnemy(e)
	c.Combat.DefaultTarget = e.Key()
	p := testhelper.DefaultProfile(keys.Flins, keys.BeginnersProtector)
	p.Base.Cons = cons
	idx, err := c.AddChar(p)
	if err != nil {
		t.Fatal(err)
	}
	c.Player.SetActive(idx)
	if err := c.Init(); err != nil {
		t.Fatal(err)
	}
	return c, c.Player.ByIndex(idx).Character.(*char)
}

// Game text: the regular Burst has a 20 s cooldown.
func TestBurstCooldown(t *testing.T) {
	c, me := setup(t, 0)
	me.Energy = me.EnergyMax
	if err := c.Player.Exec(action.ActionBurst, keys.Flins, nil); err != nil {
		t.Fatal(err)
	}
	if got := me.Cooldown(action.ActionBurst); got != 20*60 {
		t.Errorf("Burst cooldown %v frames, want %v", got, 20*60)
	}
}
