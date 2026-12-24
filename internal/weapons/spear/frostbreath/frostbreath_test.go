package frostbreath

import (
	"math"
	"testing"

	_ "github.com/genshinsim/gcsim/internal/characters/kaeya"
	_ "github.com/genshinsim/gcsim/internal/characters/xiangling"
	_ "github.com/genshinsim/gcsim/internal/weapons/sword/dullblade"
	"github.com/genshinsim/gcsim/pkg/avatar"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/testhelper"
)

// setup returns a two-member party: the wielder (R1) and a teammate, with the wielder on the field.
func setup(t *testing.T) (*core.Core, *character.CharWrapper, *character.CharWrapper) {
	t.Helper()
	c, err := core.New(core.Opt{Seed: 1})
	if err != nil {
		t.Fatal(err)
	}
	c.Combat.SetPlayer(avatar.New(c, info.Point{}, 1))
	e := enemy.New(c, info.EnemyProfile{Level: 100, Resist: make(map[attributes.Element]float64), Pos: info.Coord{R: 1}})
	c.Combat.AddEnemy(e)
	c.Combat.DefaultTarget = e.Key()
	p := testhelper.DefaultProfile(keys.Xiangling, keys.Frostbreath)
	p.Weapon.Refine = 1
	me, err := c.AddChar(p)
	if err != nil {
		t.Fatal(err)
	}
	mate, err := c.AddChar(testhelper.DefaultProfile(keys.Kaeya, keys.DullBlade))
	if err != nil {
		t.Fatal(err)
	}
	c.Player.SetActive(me)
	if err := c.Init(); err != nil {
		t.Fatal(err)
	}
	return c, c.Player.ByIndex(me), c.Player.ByIndex(mate)
}

// The passive starts only while the wielder is on the field, and its Energy goes to the other members only.
func TestFieldAndEnergy(t *testing.T) {
	c, me, mate := setup(t)
	me.Energy, mate.Energy = 0, 0
	melt := func() {
		c.Events.Emit(event.OnMelt, c.Combat.PrimaryTarget(), &info.AttackEvent{Info: info.AttackInfo{ActorIndex: me.Index(), AttackTag: attacks.AttackTagElementalArt}})
	}
	c.Player.SetActive(mate.Index())
	melt()
	if me.StatModIsActive(buffKey) || mate.Energy != 0 {
		t.Errorf("off the field: ATK buff %v, teammate Energy %v", me.StatModIsActive(buffKey), mate.Energy)
	}
	c.Player.SetActive(me.Index())
	melt()
	if !me.StatModIsActive(buffKey) {
		t.Error("on the field: no ATK buff")
	}
	if me.Energy != 0 || math.Abs(mate.Energy-6) > 1e-9 {
		t.Errorf("on the field: Energy %v for the wielder and %v for the teammate, want 0 and 6", me.Energy, mate.Energy)
	}
}
