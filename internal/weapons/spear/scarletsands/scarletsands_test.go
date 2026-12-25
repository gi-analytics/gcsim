package scarletsands

import (
	"math"
	"testing"

	_ "github.com/genshinsim/gcsim/internal/characters/xiangling"
	"github.com/genshinsim/gcsim/pkg/avatar"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/modifier"
	"github.com/genshinsim/gcsim/pkg/testhelper"
)

// The 52% bonus follows Elemental Mastery as it changes; the 28% stacks keep the Mastery of the last Skill hit.
func TestStacksKeepTheMasteryOfTheLastHit(t *testing.T) {
	c, err := core.New(core.Opt{Seed: 1})
	if err != nil {
		t.Fatal(err)
	}
	c.Combat.SetPlayer(avatar.New(c, info.Point{}, 1))
	e := enemy.New(c, info.EnemyProfile{Level: 100, Resist: make(map[attributes.Element]float64), Pos: info.Coord{R: 1}})
	c.Combat.AddEnemy(e)
	c.Combat.DefaultTarget = e.Key()
	p := testhelper.DefaultProfile(keys.Xiangling, keys.StaffOfTheScarletSands)
	p.Weapon.Refine = 1
	idx, err := c.AddChar(p)
	if err != nil {
		t.Fatal(err)
	}
	c.Player.SetActive(idx)
	if err := c.Init(); err != nil {
		t.Fatal(err)
	}
	me := c.Player.ByIndex(idx)

	em := 100.0
	me.AddStatMod(character.StatMod{
		Base:         modifier.NewBase("test-em", -1),
		AffectedStat: attributes.EM,
		Amount: func() []float64 {
			m := make([]float64, attributes.EndStatType)
			m[attributes.EM] = em
			return m
		},
	})
	base := me.NonExtraStat(attributes.EM) - em
	flat := me.NonExtraStat(attributes.ATK)
	check := func(when string, want float64) {
		t.Helper()
		if got := me.Stat(attributes.ATK) - flat; math.Abs(got-want) > 1e-6 {
			t.Errorf("%v: %v ATK from the weapon, want %v", when, got, want)
		}
	}
	hit := func() {
		ae := &info.AttackEvent{Info: info.AttackInfo{ActorIndex: idx, AttackTag: attacks.AttackTagElementalArt}}
		c.Events.Emit(event.OnEnemyDamage, c.Combat.PrimaryTarget(), ae, 1.0, false)
	}

	check("no stacks", 0.52*(base+100))
	hit()
	check("one stack", 0.52*(base+100)+0.28*(base+100))
	em = 300
	check("Mastery raised after the hit", 0.52*(base+300)+0.28*(base+100))
	hit()
	check("next hit", 0.52*(base+300)+2*0.28*(base+300))
	em = 0
	check("Mastery gone after the hit", 0.52*base+2*0.28*(base+300))
}
