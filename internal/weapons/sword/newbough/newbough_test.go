package newbough

import (
	"math"
	"testing"

	_ "github.com/genshinsim/gcsim/internal/characters/kaeya"
	"github.com/genshinsim/gcsim/pkg/avatar"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/reactable"
	"github.com/genshinsim/gcsim/pkg/testhelper"
)

// A hit earns its stack by landing: its own damage still counts the stacks from before it.
func TestStackCountsFromTheNextHit(t *testing.T) {
	c, err := core.New(core.Opt{Seed: 1})
	if err != nil {
		t.Fatal(err)
	}
	c.Combat.SetPlayer(avatar.New(c, info.Point{}, 1))
	e := enemy.New(c, info.EnemyProfile{Level: 100, Resist: make(map[attributes.Element]float64), Pos: info.Coord{R: 1}})
	c.Combat.AddEnemy(e)
	c.Combat.DefaultTarget = e.Key()
	p := testhelper.DefaultProfile(keys.Kaeya, keys.NewBough)
	p.Weapon.Refine = 1
	i, err := c.AddChar(p)
	if err != nil {
		t.Fatal(err)
	}
	c.Player.SetActive(i)
	if err := c.Init(); err != nil {
		t.Fatal(err)
	}
	me := c.Player.ByIndex(i)
	me.AddStatus(reactable.RadianceSwirlKey, 600, false)
	c.Events.Emit(event.OnSkill)

	ai := info.AttackInfo{ActorIndex: i, AttackTag: attacks.AttackTagDirectStellarConduct}
	hit := &info.AttackEvent{Info: ai}
	want := 0.0
	for range 4 {
		c.Events.Emit(event.OnEnemyHit, e, hit)
		if x := me.ReactBonus(ai); math.Abs(x-want) > 1e-9 {
			t.Errorf("the hit's own bonus: %v, want %v", x, want)
		}
		c.Events.Emit(event.OnEnemyDamage, e, hit, 1.0, false)
		want = math.Min(want+0.08, 0.24)
		if x := me.ReactBonus(ai); math.Abs(x-want) > 1e-9 {
			t.Errorf("after the hit: %v, want %v", x, want)
		}
		for range 60 { // the 1 s between two stacks
			c.F++
			c.Tick()
		}
	}
}
