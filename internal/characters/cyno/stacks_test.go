package cyno

import (
	"strings"
	"testing"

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
	"github.com/genshinsim/gcsim/pkg/reactable"
	"github.com/genshinsim/gcsim/pkg/testhelper"
)

func cynoTeam(t *testing.T, cons int) (*core.Core, *enemy.Enemy, *char, int) {
	t.Helper()
	c, _ := core.New(core.Opt{Seed: 1})
	c.Combat.SetPlayer(avatar.New(c, info.Point{}, 1))
	e := enemy.New(c, info.EnemyProfile{Level: 100, Resist: make(map[attributes.Element]float64), Pos: info.Coord{R: 1}})
	c.Combat.AddEnemy(e)
	c.Combat.DefaultTarget = e.Key()
	prof := testhelper.DefaultProfile(keys.Cyno, keys.Deathmatch)
	prof.Base.Cons = cons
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
	return c, e, cy, next
}

func runFrames(c *core.Core, frames int) {
	for range frames {
		c.F++
		c.Tick()
	}
}

// C2: every character affected by Together We Rise counts their own Normal and Charged Attack hits. Cyno's count goes along when he
// hands the effect over, and starts at 0 with his next one.
func TestC2StacksPerCharacter(t *testing.T) {
	c, e, cy, next := cynoTeam(t, 2)
	idx := cy.Index()
	hit := func(by int) {
		c.Events.Emit(event.OnEnemyHit, e, &info.AttackEvent{Info: info.AttackInfo{ActorIndex: by, AttackTag: attacks.AttackTagNormal}})
		runFrames(c, 8)
	}
	want := func(when string, own, other int) {
		t.Helper()
		if cy.c2RevStacks[idx] != own || cy.c2RevStacks[next] != other {
			t.Errorf("%s: Cyno %d, next %d stacks, want %d and %d", when, cy.c2RevStacks[idx], cy.c2RevStacks[next], own, other)
		}
	}

	e.AddStatus(reactable.StellarConductRadianceKey, 1200, true)
	cy.revelationOnSkill()
	for range 3 {
		hit(idx)
	}
	want("three hits", 3, 0)
	runFrames(c, 124) // the 2s count from the state's start, 26 frames after the press
	c.Player.SetActive(next)
	c.Events.Emit(event.OnCharacterSwap, idx, next)
	want("handed over", 3, 3)
	hit(next)
	want("a hit of the next character", 3, 4)
	c.Player.SetActive(idx)
	cy.revelationOnSkill()
	want("Cyno's next effect", 0, 4)
}

// The Duststalker Bolts of a Judication Skill hit on the frame of its Mortuary Rite, one after the other behind it: what a hit
// gives counts for the ones after it.
func TestBoltsFollowMortuaryRite(t *testing.T) {
	c, _, cy, _ := cynoTeam(t, 0)
	rite, bolts, early := 0, []int{}, 0
	landed := 0
	c.Events.Subscribe(event.OnEnemyHit, func(args ...any) {
		if !strings.HasPrefix(args[1].(*info.AttackEvent).Info.Abil, "Duststalker Bolt") {
			return
		}
		if landed != len(bolts) {
			t.Errorf("bolt %d lands after the effects of %d bolts", landed+1, len(bolts))
		}
		landed++
	}, "bolts-order-test")
	c.Events.Subscribe(event.OnEnemyDamage, func(args ...any) {
		ae := args[1].(*info.AttackEvent)
		switch {
		case ae.Info.Abil == skillBName:
			rite = c.F
		case strings.HasPrefix(ae.Info.Abil, "Duststalker Bolt"):
			bolts = append(bolts, c.F)
			if rite == 0 {
				early++
			}
		}
	}, "bolts-test")
	cy.AddStatus(burstKey, 600, false)
	cy.AddStatus(a1Key, 600, false)
	if _, err := cy.skillB(); err != nil {
		t.Fatal(err)
	}
	runFrames(c, 90)
	if rite == 0 || len(bolts) != 3 || early > 0 {
		t.Fatalf("rite at %d, bolts at %v, %d of them before it", rite, bolts, early)
	}
	for _, f := range bolts {
		if f != rite {
			t.Errorf("a bolt hit at %d, the Mortuary Rite at %d", f, rite)
		}
	}
}
