package odette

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

	_ "github.com/genshinsim/gcsim/internal/weapons/sword/dullblade"
)

// A dance of the old Dance Double that is due on the frame the new one appears still happens, and no later one does.
func TestOldDanceDoubleOnSummonFrame(t *testing.T) {
	c, _ := core.New(core.Opt{Seed: 1})
	c.Combat.SetPlayer(avatar.New(c, info.Point{}, 1))
	e := enemy.New(c, info.EnemyProfile{Level: 100, Resist: make(map[attributes.Element]float64), Pos: info.Coord{R: 1}})
	c.Combat.AddEnemy(e)
	c.Combat.DefaultTarget = e.Key()
	idx, err := c.AddChar(testhelper.DefaultProfile(keys.Odette, keys.DullBlade))
	if err != nil {
		t.Fatal(err)
	}
	c.Player.SetActive(idx)
	if err := c.Init(); err != nil {
		t.Fatal(err)
	}
	o := c.Player.ByIndex(idx).Character.(*char)
	type dance struct {
		f    int
		abil string
	}
	got := []dance{}
	c.Events.Subscribe(event.OnEnemyDamage, func(args ...any) {
		got = append(got, dance{c.F, args[1].(*info.AttackEvent).Info.Abil})
	}, "dance-test")
	o.startDanceDouble(danceDoublePlume, skillFirstTickDelay, false)
	start := c.F
	for c.F < start+skillFirstTickDelay+skillFirstTickDelay+5 {
		c.F++
		if c.F == start+skillFirstTickDelay {
			o.startDanceDouble(danceDoublePlume, skillFirstTickDelay, false)
		}
		c.Tick()
	}
	want := []dance{{start + skillFirstTickDelay, "\"Plume\" Dance Move"}, {start + 2*skillFirstTickDelay, "\"Plume\" Dance Move"}}
	if len(got) != len(want) || got[0] != want[0] || got[1] != want[1] {
		t.Errorf("dances %v, want %v", got, want)
	}
}
