package whitelakefrostfeather

import (
	"math"
	"testing"

	_ "github.com/genshinsim/gcsim/internal/characters/kaeya"
	_ "github.com/genshinsim/gcsim/internal/characters/xiangling"
	_ "github.com/genshinsim/gcsim/internal/weapons/spear/deathmatch"
	"github.com/genshinsim/gcsim/pkg/avatar"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/testhelper"
)

// At 3 stacks the wielder's Stellar hits restore Energy and their own share of a Stellar Swirl gets the CRIT DMG; below 3 stacks neither happens,
// and the other members' shares never get it.
func TestThreeStacks(t *testing.T) {
	c, err := core.New(core.Opt{Seed: 1})
	if err != nil {
		t.Fatal(err)
	}
	c.Combat.SetPlayer(avatar.New(c, info.Point{}, 1))
	e := enemy.New(c, info.EnemyProfile{Level: 100, Resist: make(map[attributes.Element]float64), Pos: info.Coord{R: 1}})
	c.Combat.AddEnemy(e)
	c.Combat.DefaultTarget = e.Key()
	p := testhelper.DefaultProfile(keys.Kaeya, keys.WhitelakeFrostfeather)
	p.Weapon.Refine = 1
	me, err := c.AddChar(p)
	if err != nil {
		t.Fatal(err)
	}
	mate, err := c.AddChar(testhelper.DefaultProfile(keys.Xiangling, keys.Deathmatch))
	if err != nil {
		t.Fatal(err)
	}
	c.Player.SetActive(me)
	if err := c.Init(); err != nil {
		t.Fatal(err)
	}
	char := c.Player.ByIndex(me)
	char.Energy = 0
	hit := func(tag attacks.AttackTag, ev event.Event) {
		c.Events.Emit(ev, c.Combat.PrimaryTarget(), &info.AttackEvent{Info: info.AttackInfo{ActorIndex: me, AttackTag: tag}}, 1.0, false)
	}
	share := func(who int) float64 {
		ae := &info.AttackEvent{Info: info.AttackInfo{ActorIndex: who, AttackTag: attacks.AttackTagReactionStellarSwirl}}
		c.Events.Emit(event.OnSpecialReactionAttack, c.Combat.PrimaryTarget(), ae)
		return ae.Snapshot.Stats[attributes.CD]
	}
	for stacks := 1; stacks <= 3; stacks++ {
		if x := share(me); x != 0 {
			t.Errorf("%v stacks: CRIT DMG %v on the wielder's share", stacks-1, x)
		}
		hit(attacks.AttackTagDirectStellarSwirl, event.OnEnemyDamage)
		if char.Energy != 0 {
			t.Errorf("%v stacks: %v Energy", stacks-1, char.Energy)
		}
		hit(attacks.AttackTagElementalArt, event.OnEnemyHit)
		for range 7 {
			c.F++
			c.Tick()
		}
	}
	if x := share(me); math.Abs(x-0.5) > 1e-9 {
		t.Errorf("3 stacks: CRIT DMG %v on the wielder's share, want 0.5", x)
	}
	if x := share(mate); x != 0 {
		t.Errorf("another member's share got CRIT DMG %v", x)
	}
	hit(attacks.AttackTagDirectStellarSwirl, event.OnEnemyDamage)
	if math.Abs(char.Energy-4) > 1e-9 {
		t.Errorf("3 stacks: %v Energy, want 4", char.Energy)
	}
}
