package cyno

import (
	"testing"

	_ "github.com/genshinsim/gcsim/internal/characters/xiangling"
	_ "github.com/genshinsim/gcsim/internal/weapons/spear/deathmatch"
	"github.com/genshinsim/gcsim/pkg/avatar"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/reactable"
	"github.com/genshinsim/gcsim/pkg/testhelper"
)

// C1 Together We Rise: +200 EM while Pactsworn Pathclearer and Radiance: Stellar-Conduct both last, whichever starts first.
// Held for 2s, it goes to the next character on the field for the state's remaining time as it was last written (every 0.2s).
func TestTogetherWeRiseFollowsRadiance(t *testing.T) {
	c, _ := core.New(core.Opt{Seed: 1})
	c.Combat.SetPlayer(avatar.New(c, info.Point{}, 1))
	e := enemy.New(c, info.EnemyProfile{Level: 100, Resist: make(map[attributes.Element]float64), Pos: info.Coord{R: 1}})
	c.Combat.AddEnemy(e)
	prof := testhelper.DefaultProfile(keys.Cyno, keys.Deathmatch)
	prof.Base.Cons = 1
	idx, err := c.AddChar(prof)
	if err != nil {
		t.Fatal(err)
	}
	next, err := c.AddChar(testhelper.DefaultProfile(keys.Xiangling, keys.Deathmatch))
	if err != nil {
		t.Fatal(err)
	}
	c.Player.SetActive(idx)
	cy := c.Player.ByIndex(idx).Character.(*char)
	cy.revelation = true
	if err := c.Init(); err != nil {
		t.Fatal(err)
	}
	cy.revelation = true
	run := func(frames int) {
		for range frames {
			c.F++
			c.Tick()
		}
	}
	other := c.Player.ByIndex(next)
	base, otherBase := cy.Stat(attributes.EM), other.Stat(attributes.EM)
	want := func(when string, got, em float64) {
		t.Helper()
		if d := got - em; d > 1e-6 || d < -1e-6 {
			t.Errorf("%s: EM %v, want %v", when, got, em)
		}
	}

	cy.revelationOnSkill() // +100 EM of the state itself
	run(30)
	want("state without Radiance", cy.Stat(attributes.EM), base+100)
	e.AddStatus(reactable.StellarConductRadianceKey, 60, true)
	want("Radiance starts during the state", cy.Stat(attributes.EM), base+300)
	run(62)
	want("Radiance is over", cy.Stat(attributes.EM), base+100)
	e.AddStatus(reactable.StellarConductRadianceKey, 600, true)
	run(148)
	c.Player.SetActive(next)
	c.Events.Emit(event.OnCharacterSwap, idx, next)
	want("handed over after 2s", other.Stat(attributes.EM), otherBase+200)
	want("Cyno off the field", cy.Stat(attributes.EM), base)
	// 385 frames from the press, swapped out at 240; the time is written every 12 frames from 26 on, last at 230
	run(154)
	want("the state itself is over, the time last written is not", other.Stat(attributes.EM), otherBase+200)
	run(1)
	want("the time last written is over", other.Stat(attributes.EM), otherBase)
}
