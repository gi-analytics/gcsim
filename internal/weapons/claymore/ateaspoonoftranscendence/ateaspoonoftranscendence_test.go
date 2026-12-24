package ateaspoonoftranscendence

import (
	"math"
	"testing"

	_ "github.com/genshinsim/gcsim/internal/characters/beidou"
	_ "github.com/genshinsim/gcsim/internal/characters/kaeya"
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
	p := testhelper.DefaultProfile(keys.Beidou, keys.ATeaspoonOfTranscendence)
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

// Charged Attack hits add stacks only while the wielder is on the field.
func TestFieldStacks(t *testing.T) {
	c, me, mate := setup(t)
	bonus := func() float64 {
		return me.ReactBonus(info.AttackInfo{ActorIndex: me.Index(), AttackTag: attacks.AttackTagDirectStellarSwirl})
	}
	charged := func() {
		c.Events.Emit(event.OnEnemyHit, c.Combat.PrimaryTarget(), &info.AttackEvent{Info: info.AttackInfo{ActorIndex: me.Index(), AttackTag: attacks.AttackTagExtra}})
	}
	c.Player.SetActive(mate.Index())
	charged()
	if x := bonus(); x != 0 {
		t.Errorf("off the field: %v bonus", x)
	}
	c.Player.SetActive(me.Index())
	charged()
	if x := bonus(); math.Abs(x-0.16) > 1e-9 {
		t.Errorf("one stack on the field: %v bonus, want 0.16", x)
	}
}
