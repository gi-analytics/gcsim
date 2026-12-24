package cinnabar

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
	p := testhelper.DefaultProfile(keys.Kaeya, keys.CinnabarSpindle)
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
	return c, c.Player.ByIndex(me), c.Player.ByIndex(mate)
}

// The bonus covers the Skill hits of 0.1s, and the 1.5s cooldown counts from the first of them.
func TestCooldownFromTheHit(t *testing.T) {
	c, me, _ := setup(t)
	want := me.TotalDef(false) * 0.4
	for _, x := range []struct {
		frame int
		bonus bool
	}{{0, true}, {5, true}, {6, false}, {89, false}, {90, true}} {
		for c.F < x.frame {
			c.F++
			c.Tick()
		}
		ae := &info.AttackEvent{Info: info.AttackInfo{ActorIndex: me.Index(), AttackTag: attacks.AttackTagElementalArt}}
		c.Events.Emit(event.OnEnemyHit, c.Combat.PrimaryTarget(), ae)
		if got := ae.Info.FlatDmg; (got > 0) != x.bonus || (x.bonus && math.Abs(got-want) > 1e-6) {
			t.Errorf("frame %v: %v flat DMG, bonus wanted %v (%v)", x.frame, got, x.bonus, want)
		}
	}
}
