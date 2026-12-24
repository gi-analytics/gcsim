package torrentsofspring

import (
	"math"
	"testing"

	_ "github.com/genshinsim/gcsim/internal/characters/beidou"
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

// party makes the wielder and another character, the wielder on the field.
func party(t *testing.T, wielder, other keys.Char, weapon, otherWeapon keys.Weapon, refine int) (c *core.Core, me, mate int) {
	t.Helper()
	c, err := core.New(core.Opt{Seed: 1})
	if err != nil {
		t.Fatal(err)
	}
	c.Combat.SetPlayer(avatar.New(c, info.Point{}, 1))
	e := enemy.New(c, info.EnemyProfile{Level: 100, Resist: make(map[attributes.Element]float64), Pos: info.Coord{R: 1}})
	c.Combat.AddEnemy(e)
	c.Combat.DefaultTarget = e.Key()
	p := testhelper.DefaultProfile(wielder, weapon)
	p.Weapon.Refine = refine
	if me, err = c.AddChar(p); err != nil {
		t.Fatal(err)
	}
	if mate, err = c.AddChar(testhelper.DefaultProfile(other, otherWeapon)); err != nil {
		t.Fatal(err)
	}
	c.Player.SetActive(me)
	if err := c.Init(); err != nil {
		t.Fatal(err)
	}
	return c, me, mate
}

func run(c *core.Core, frames int) {
	for range frames {
		c.F++
		c.Tick()
	}
}

func near(a, b float64) bool { return math.Abs(a-b) < 1e-6 }

// An Electro hit gives the character on the field +20% Stellar-Conduct DMG for 15s; a Stellar-Conduct hit of the wielder during it makes that 40% and adds 16% ATK.
func TestAttendantsMeasure(t *testing.T) {
	c, me, mate := party(t, keys.Beidou, keys.Xiangling, keys.TorrentsOfSpring, keys.Deathmatch, 1)
	char := c.Player.ByIndex(me)
	hit := func(ele attributes.Element, tag attacks.AttackTag) {
		c.Events.Emit(event.OnEnemyDamage, c.Combat.PrimaryTarget(), &info.AttackEvent{Info: info.AttackInfo{ActorIndex: me, Element: ele, AttackTag: tag}}, 1.0, false)
	}
	bonus := func(who int) float64 {
		return c.Player.ByIndex(who).ReactBonus(info.AttackInfo{ActorIndex: who, AttackTag: attacks.AttackTagDirectStellarConduct})
	}
	atk, zero := char.Stat(attributes.ATKP), [2]float64{bonus(me), bonus(mate)}
	check := func(what string, wantATK, wantMe, wantMate float64) {
		t.Helper()
		if a, b, m := char.Stat(attributes.ATKP)-atk, bonus(me)-zero[0], bonus(mate)-zero[1]; !near(a, wantATK) || !near(b, wantMe) || !near(m, wantMate) {
			t.Errorf("%v: ATK %v, Stellar-Conduct %v / %v, want %v, %v / %v", what, a, b, m, wantATK, wantMe, wantMate)
		}
	}

	hit(attributes.Cryo, attacks.AttackTagDirectStellarConduct)
	check("no Electro hit yet", 0, 0, 0)
	hit(attributes.Electro, attacks.AttackTagElementalArt)
	check("Electro hit", 0, 0.2, 0)
	hit(attributes.Electro, attacks.AttackTagDirectStellarConduct)
	check("enhanced", 0.16, 0.4, 0)
	c.Player.SetActive(mate)
	check("another member on the field", 0.16, 0, 0.4)
	run(c, 899)
	check("just before 15s", 0.16, 0, 0.4)
	run(c, 1)
	check("after 15s", 0, 0, 0)
	hit(attributes.Electro, attacks.AttackTagElementalArt)
	check("a new Electro hit starts without the enhancement", 0, 0, 0.2)
}
