package blizzard

import (
	"math"
	"testing"

	_ "github.com/genshinsim/gcsim/internal/characters/kaeya"
	_ "github.com/genshinsim/gcsim/internal/characters/xiangling"
	_ "github.com/genshinsim/gcsim/internal/weapons/spear/deathmatch"
	_ "github.com/genshinsim/gcsim/internal/weapons/sword/dullblade"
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

// The CRIT Rate against a Cryo enemy also counts in the wearer's share of a Lunar or Stellar reaction, not in the other members' shares.
func TestShareCritRate(t *testing.T) {
	c, err := core.New(core.Opt{Seed: 1})
	if err != nil {
		t.Fatal(err)
	}
	c.Combat.SetPlayer(avatar.New(c, info.Point{}, 1))
	e := enemy.New(c, info.EnemyProfile{Level: 100, Resist: make(map[attributes.Element]float64), Pos: info.Coord{R: 1}})
	c.Combat.AddEnemy(e)
	c.Combat.DefaultTarget = e.Key()
	p := testhelper.DefaultProfile(keys.Kaeya, keys.DullBlade)
	p.Sets[keys.BlizzardStrayer] = 4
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
	e.AttachOrRefill(&info.AttackEvent{Info: info.AttackInfo{ActorIndex: mate, Element: attributes.Cryo, Durability: 50}})
	share := func(who int) float64 {
		ae := &info.AttackEvent{Info: info.AttackInfo{ActorIndex: who, AttackTag: attacks.AttackTagReactionStellarSwirl}}
		c.Events.Emit(event.OnSpecialReactionAttack, c.Combat.PrimaryTarget(), ae)
		return ae.Snapshot.Stats[attributes.CR]
	}
	if x := share(me) - share(mate); math.Abs(x-0.2) > 1e-9 {
		t.Errorf("wearer's share has %v more CRIT Rate than the other member's, want 0.2", x)
	}
	if x := share(mate); x != 0 {
		t.Errorf("another member's share got %v CRIT Rate", x)
	}
}
