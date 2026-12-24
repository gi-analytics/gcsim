package reliquary

import (
	"math"
	"testing"

	_ "github.com/genshinsim/gcsim/internal/characters/kaeya"
	_ "github.com/genshinsim/gcsim/internal/characters/sucrose"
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
	p := testhelper.DefaultProfile(keys.Sucrose, keys.ReliquaryOfTruth)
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

// Moon of Truth starts only from the Lunar-Bloom DMG of a wielder on the field.
func TestFieldLunarBloom(t *testing.T) {
	c, me, mate := setup(t)
	bloom := func() {
		c.Events.Emit(event.OnEnemyDamage, c.Combat.PrimaryTarget(), &info.AttackEvent{Info: info.AttackInfo{ActorIndex: me.Index(), AttackTag: attacks.AttackTagDirectLunarBloom}}, 1.0, false)
	}
	before := me.Stat(attributes.CD)
	c.Player.SetActive(mate.Index())
	bloom()
	if x := me.Stat(attributes.CD) - before; x != 0 {
		t.Errorf("off the field: %v CRIT DMG", x)
	}
	c.Player.SetActive(me.Index())
	bloom()
	if x := me.Stat(attributes.CD) - before; math.Abs(x-0.24) > 1e-9 {
		t.Errorf("on the field: %v CRIT DMG, want 0.24", x)
	}
}
