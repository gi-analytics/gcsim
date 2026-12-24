package silverdawn

import (
	"math"
	"testing"

	_ "github.com/genshinsim/gcsim/internal/characters/fischl"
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

// The Bequest: 6s from the Skill, 3s more for every Stellar hit, 8 times at most and once every 0.1s; the next Skill starts over. The Energy comes without it too, once every 18s.
func TestBequest(t *testing.T) {
	c, me, _ := party(t, keys.Fischl, keys.Xiangling, keys.Silverdawn, keys.Deathmatch, 1)
	char := c.Player.ByIndex(me)
	base := char.Stat(attributes.ATKP)
	on := func() bool { return near(char.Stat(attributes.ATKP)-base, 0.4) }
	off := func() bool { return near(char.Stat(attributes.ATKP), base) }
	stellar := func() {
		c.Events.Emit(event.OnEnemyDamage, c.Combat.PrimaryTarget(), &info.AttackEvent{Info: info.AttackInfo{ActorIndex: me, AttackTag: attacks.AttackTagDirectStellarConduct}}, 1.0, false)
	}

	char.Energy = 0
	stellar()
	if !near(char.Energy, 10) || !off() {
		t.Fatalf("without the Bequest: %v Energy, want 10; ATK bonus must be off", char.Energy)
	}
	c.Events.Emit(event.OnSkill)
	run(c, 359)
	if !on() {
		t.Error("ATK bonus gone before 6s")
	}
	run(c, 1)
	if !off() {
		t.Error("ATK bonus still on after 6s")
	}

	c.Events.Emit(event.OnBurst)
	stellar()
	stellar() // the same frame: only one extension
	run(c, 539)
	if !on() {
		t.Error("one extension: gone before 9s")
	}
	run(c, 1)
	if !off() {
		t.Error("one extension: still on after 9s")
	}
	if !near(char.Energy, 10) {
		t.Errorf("Energy again before 18s: %v", char.Energy)
	}

	c.Events.Emit(event.OnSkill)
	for range 10 {
		stellar()
		run(c, 6)
	}
	run(c, 30*60-60-1)
	if !on() {
		t.Error("eight extensions: gone before 30s")
	}
	run(c, 1)
	if !off() {
		t.Error("more than eight extensions")
	}
	stellar()
	if !near(char.Energy, 20) {
		t.Errorf("a hit more than 18s after the first: %v Energy, want 20", char.Energy)
	}
}

// The CRIT DMG is the wielder's alone, on Stellar hits and on their share of a Stellar Swirl.
func TestStellarCritDMG(t *testing.T) {
	c, me, mate := party(t, keys.Fischl, keys.Xiangling, keys.Silverdawn, keys.Deathmatch, 5)
	share := func(who int, tag attacks.AttackTag) float64 {
		ae := &info.AttackEvent{Info: info.AttackInfo{ActorIndex: who, AttackTag: tag}}
		c.Events.Emit(event.OnSpecialReactionAttack, c.Combat.PrimaryTarget(), ae)
		return ae.Snapshot.Stats[attributes.CD]
	}
	if x := share(me, attacks.AttackTagReactionStellarSwirl); x != 0 {
		t.Errorf("CRIT DMG %v without the Bequest", x)
	}
	c.Events.Emit(event.OnSkill)
	if x := share(me, attacks.AttackTagReactionStellarSwirl); !near(x, 0.88) {
		t.Errorf("wielder's share: CRIT DMG %v, want 0.88", x)
	}
	if x := share(mate, attacks.AttackTagReactionStellarSwirl); x != 0 {
		t.Errorf("another member's share got %v", x)
	}
}
