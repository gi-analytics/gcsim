package vividnotions

import (
	"testing"

	_ "github.com/genshinsim/gcsim/internal/characters/sucrose"
	"github.com/genshinsim/gcsim/pkg/avatar"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/testhelper"
)

// Every plunge that hits the ground ends the effect 0.1s later, also one whose element is on cooldown (Volcano Kablam right
// after another hit). The falling hit does not.
func TestGroundHitEndsTheEffect(t *testing.T) {
	c, _ := core.New(core.Opt{Seed: 1})
	c.Combat.SetPlayer(avatar.New(c, info.Point{}, 1))
	e := enemy.New(c, info.EnemyProfile{Level: 100, Resist: make(map[attributes.Element]float64), Pos: info.Coord{R: 1}})
	c.Combat.AddEnemy(e)
	c.Combat.DefaultTarget = e.Key()
	idx, err := c.AddChar(testhelper.DefaultProfile(keys.Sucrose, keys.VividNotions))
	if err != nil {
		t.Fatal(err)
	}
	c.Player.SetActive(idx)
	if err := c.Init(); err != nil {
		t.Fatal(err)
	}
	char := c.Player.ByIndex(idx)
	for i, x := range []struct {
		name string
		u    info.Durability
		left bool
	}{{"first plunge", 25, false}, {"plunge on cooldown", 25, false}, {"falling hit", 0, true}} {
		c.Events.Emit(event.OnSkill)
		c.QueueAttack(info.AttackInfo{
			ActorIndex: idx,
			Abil:       x.name,
			AttackTag:  attacks.AttackTagPlunge,
			ICDTag:     attacks.ICDTagNormalAttack,
			ICDGroup:   attacks.ICDGroupDefault,
			Element:    attributes.Anemo,
			Durability: x.u,
			Mult:       1,
		}, combat.NewCircleHitOnTarget(c.Combat.Player(), nil, 5), 0, 0)
		for range 8 {
			c.F++
			c.Tick()
		}
		if got := char.StatusIsActive(skillBurstBuff); got != x.left {
			t.Errorf("hit %d (%s): effect left: %v, want %v", i+1, x.name, got, x.left)
		}
	}
}
