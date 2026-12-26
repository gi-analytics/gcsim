package mizuki

import (
	"slices"
	"testing"

	_ "github.com/genshinsim/gcsim/internal/weapons/catalyst/apprentice"
	"github.com/genshinsim/gcsim/pkg/avatar"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/gadget"
	"github.com/genshinsim/gcsim/pkg/testhelper"
)

// firstShockwave runs one Burst and returns the frame of the first Munen Shockwave. With endsAt > 0 a gadget runs out on that frame; order
// says what happened on it.
func firstShockwave(t *testing.T, endsAt int) (int, []string) {
	t.Helper()
	c, _ := core.New(core.Opt{Seed: 1})
	c.Combat.SetPlayer(avatar.New(c, info.Point{}, 1))
	e := enemy.New(c, info.EnemyProfile{Level: 100, Resist: make(map[attributes.Element]float64), Pos: info.Coord{R: 1}})
	c.Combat.AddEnemy(e)
	prof := testhelper.DefaultProfile(keys.YumemizukiMizuki, keys.ApprenticesNotes)
	prof.Talents = info.TalentProfile{Attack: 10, Skill: 10, Burst: 10}
	idx, err := c.AddChar(prof)
	if err != nil {
		t.Fatal(err)
	}
	c.Player.SetActive(idx)
	if err := c.Init(); err != nil {
		t.Fatal(err)
	}
	c.Combat.DefaultTarget = e.Key()
	c.Player.ByIndex(idx).Energy = c.Player.ByIndex(idx).EnergyMax
	first, start := 0, c.F
	var order []string
	c.Events.Subscribe(event.OnEnemyDamage, func(args ...any) {
		if args[1].(*info.AttackEvent).Info.Abil == snackDmgName && first == 0 {
			first = c.F - start
			order = append(order, "shockwave")
		}
	}, "snack-test")
	if err := c.Player.Exec(action.ActionBurst, keys.YumemizukiMizuki, nil); err != nil {
		t.Fatal(err)
	}
	for f := 1; f <= 10*60 && first == 0; f++ {
		c.F++
		c.Tick()
		if endsAt > 0 && f == endsAt-10 {
			g := gadget.New(c, info.Point{}, 1, info.GadgetTypTest)
			g.Duration = 10
			g.OnExpiry = func() { order = append(order, "gadget ends") }
			c.Combat.AddGadget(&testGadget{g})
		}
	}
	return first, order
}

type testGadget struct{ *gadget.Gadget }

func (*testGadget) HandleAttack(*info.AttackEvent) float64  { return 0 }
func (*testGadget) SetDirection(info.Point)                 {}
func (*testGadget) SetDirectionToClosestEnemy()             {}
func (*testGadget) CalcTempDirection(info.Point) info.Point { return info.DefaultDirection() }

// A snack picked up on the frame a Stellar Vortex (or any other gadget) runs out: the gadget ends first, then the shockwave lands.
func TestShockwaveLandsAfterGadgetsThatEnd(t *testing.T) {
	at, _ := firstShockwave(t, 0)
	if at == 0 {
		t.Fatal("no shockwave")
	}
	again, order := firstShockwave(t, at)
	if again != at || !slices.Equal(order, []string{"gadget ends", "shockwave"}) {
		t.Errorf("shockwave at %df (alone %df), order %v", again, at, order)
	}
}
