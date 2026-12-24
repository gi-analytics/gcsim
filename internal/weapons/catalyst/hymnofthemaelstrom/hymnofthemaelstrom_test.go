package hymnofthemaelstrom

import (
	"math"
	"testing"

	_ "github.com/genshinsim/gcsim/internal/characters/barbara"
	_ "github.com/genshinsim/gcsim/internal/characters/xiangling"
	_ "github.com/genshinsim/gcsim/internal/weapons/spear/deathmatch"
	"github.com/genshinsim/gcsim/pkg/avatar"
	"github.com/genshinsim/gcsim/pkg/core"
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

// Every heal of the wielder is a stack for 10s, three at most; a Stellar Swirl makes them 75% stronger for 5s. The ATK goes to the character on the field.
func TestStacks(t *testing.T) {
	c, me, mate := party(t, keys.Barbara, keys.Xiangling, keys.HymnOfTheMaelstrom, keys.Deathmatch, 1)
	char, other := c.Player.ByIndex(me), c.Player.ByIndex(mate)
	char.BaseStats[attributes.HP] += 60000 // over 60,000 Max HP, where the ATK reaches its limit
	heal := func(who int) { c.Events.Emit(event.OnHeal, &info.HealInfo{Caller: who, Target: me}, me, 1.0, 0.0, 1.0) }
	hp, atk, atkOther := char.Stat(attributes.HPP), char.Stat(attributes.ATKP), other.Stat(attributes.ATKP)
	check := func(what string, wantHP, wantATK, wantOther float64) {
		t.Helper()
		if h, a, o := char.Stat(attributes.HPP)-hp, char.Stat(attributes.ATKP)-atk, other.Stat(attributes.ATKP)-atkOther; !near(h, wantHP) || !near(a, wantATK) || !near(o, wantOther) {
			t.Errorf("%v: Max HP %v, ATK %v / %v, want %v, %v / %v", what, h, a, o, wantHP, wantATK, wantOther)
		}
	}

	heal(mate)
	check("a heal of another member", 0, 0, 0)
	heal(me)
	check("one stack", 0.04, 0.08, 0)
	run(c, 60)
	for range 4 {
		heal(me)
	}
	check("three stacks at most", 0.12, 0.24, 0)
	c.Events.Emit(event.OnStellarSwirl, c.Combat.PrimaryTarget(), &info.AttackEvent{Info: info.AttackInfo{ActorIndex: mate}})
	check("after a Stellar Swirl", 0.21, 0.42, 0)
	c.Player.SetActive(mate)
	check("another member on the field", 0.21, 0, 0.42)
	run(c, 300)
	check("5s later", 0.12, 0, 0.24)
	run(c, 299)
	check("just before the stacks end", 0.12, 0, 0.24)
	run(c, 1)
	check("10s after the last heal", 0, 0, 0)
}

// Below 40,000 Max HP there is no ATK.
func TestHPLine(t *testing.T) {
	c, me, _ := party(t, keys.Barbara, keys.Xiangling, keys.HymnOfTheMaelstrom, keys.Deathmatch, 5)
	char := c.Player.ByIndex(me)
	atk := char.Stat(attributes.ATKP)
	c.Events.Emit(event.OnHeal, &info.HealInfo{Caller: me, Target: me}, me, 1.0, 0.0, 1.0)
	if d := char.Stat(attributes.ATKP) - atk; char.MaxHP() >= 40000 || !near(d, 0) {
		t.Errorf("ATK %v at %v Max HP", d, char.MaxHP())
	}
}
