package mavuika

import (
	"testing"

	_ "github.com/genshinsim/gcsim/internal/weapons/claymore/waster"
	"github.com/genshinsim/gcsim/pkg/avatar"
	"github.com/genshinsim/gcsim/pkg/core"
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
	p := testhelper.DefaultProfile(keys.Mavuika, keys.WasterGreatsword)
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

// Game text: C1 gives 40% ATK for 8 s after gaining Fighting Spirit.
func TestC1Duration(t *testing.T) {
	c, me := setup(t, 1)
	base := me.Stat(attributes.ATKP)
	me.gainFightingSpirit(1)
	wait := func(frames int) {
		for range frames {
			c.F++
			c.Tick()
		}
	}
	wait(8*60 - 1)
	if got := me.Stat(attributes.ATKP) - base; got < 0.399 {
		t.Errorf("just before 8 s: ATK +%v, want +0.4", got)
	}
	wait(2)
	if got := me.Stat(attributes.ATKP) - base; got > 0.001 {
		t.Errorf("just after 8 s: ATK +%v, want nothing", got)
	}
}
