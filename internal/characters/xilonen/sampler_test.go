package xilonen

import (
	"testing"

	"github.com/genshinsim/gcsim/pkg/avatar"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/testhelper"

	_ "github.com/genshinsim/gcsim/internal/weapons/sword/dullblade"
)

// The Source Samples last 15s: the pulse that would fall on the 15th second itself doesn't happen.
func TestSamplesEndBeforeLastPulse(t *testing.T) {
	c, _ := core.New(core.Opt{Seed: 1})
	c.Combat.SetPlayer(avatar.New(c, info.Point{}, 1))
	e := enemy.New(c, info.EnemyProfile{Level: 100, Resist: make(map[attributes.Element]float64), Pos: info.Coord{R: 1}})
	c.Combat.AddEnemy(e)
	c.Combat.DefaultTarget = e.Key()
	idx, err := c.AddChar(testhelper.DefaultProfile(keys.Xilonen, keys.DullBlade))
	if err != nil {
		t.Fatal(err)
	}
	c.Player.SetActive(idx)
	if err := c.Init(); err != nil {
		t.Fatal(err)
	}
	x := c.Player.ByIndex(idx).Character.(*char)
	x.a1MaxPoints()
	start := c.F
	for c.F < start+15*60 {
		if !x.StatusIsActive(activeSamplerKey) {
			t.Fatalf("samples over after %d frames", c.F-start)
		}
		c.F++
		c.Tick()
	}
	if x.StatusIsActive(activeSamplerKey) {
		t.Error("samples still active 15s after they started")
	}
}
