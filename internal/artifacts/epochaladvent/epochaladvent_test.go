package epochaladvent

import (
	"math"
	"testing"

	_ "github.com/genshinsim/gcsim/internal/characters/kaeya"
	_ "github.com/genshinsim/gcsim/internal/characters/xiangling"
	_ "github.com/genshinsim/gcsim/internal/weapons/spear/deathmatch"
	_ "github.com/genshinsim/gcsim/internal/weapons/sword/favonius"
	"github.com/genshinsim/gcsim/pkg/avatar"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/testhelper"
)

// A Starspark gives +20% CRIT Rate on Cryo DMG and +40% on Stellar Cryo DMG, also in the wearer's own share of a Stellar Swirl detonation. The reaction's first hit is Anemo and gets nothing.
func TestCritRate(t *testing.T) {
	c, err := core.New(core.Opt{Seed: 1})
	if err != nil {
		t.Fatal(err)
	}
	c.Combat.SetPlayer(avatar.New(c, info.Point{}, 1))
	e := enemy.New(c, info.EnemyProfile{Level: 100, Resist: make(map[attributes.Element]float64), Pos: info.Coord{R: 1}})
	c.Combat.AddEnemy(e)
	c.Combat.DefaultTarget = e.Key()
	me, err := c.AddChar(testhelper.DefaultProfile(keys.Kaeya, keys.FavoniusSword))
	if err != nil {
		t.Fatal(err)
	}
	mate, err := c.AddChar(testhelper.DefaultProfile(keys.Xiangling, keys.Deathmatch))
	if err != nil {
		t.Fatal(err)
	}
	set, err := NewSet(c, c.Player.ByIndex(me), 4, nil)
	if err != nil {
		t.Fatal(err)
	}
	c.Player.SetActive(me)
	if err := c.Init(); err != nil {
		t.Fatal(err)
	}
	if err := set.Init(); err != nil {
		t.Fatal(err)
	}

	share := func(who int, ele attributes.Element) float64 {
		ae := &info.AttackEvent{Info: info.AttackInfo{ActorIndex: who, AttackTag: attacks.AttackTagReactionStellarSwirl, Element: ele}}
		c.Events.Emit(event.OnSpecialReactionAttack, e, ae)
		return ae.Snapshot.Stats[attributes.CR]
	}
	want := func(what string, got, want float64) {
		t.Helper()
		if math.Abs(got-want) > 1e-9 {
			t.Errorf("%v: %v CRIT Rate, want %v", what, got, want)
		}
	}
	want("no Starspark", share(me, attributes.Cryo), 0)
	c.Events.Emit(event.OnActionExec, me, action.ActionSkill, map[string]int{})
	want("detonation", share(me, attributes.Cryo), 0.4)
	want("first hit (Anemo)", share(me, attributes.Anemo), 0)
	want("another member's share", share(mate, attributes.Cryo), 0)
	c.F += decayFrame
	want("after 3s on the field", share(me, attributes.Cryo), 0)
}
