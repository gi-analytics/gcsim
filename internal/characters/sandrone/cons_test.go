package sandrone

import (
	"slices"
	"testing"

	"github.com/genshinsim/gcsim/pkg/avatar"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/testhelper"
)

// consCore: a C6 Sandrone on the field, and the frames her attack `abil` lands on.
func consCore(t *testing.T, abil string) (*core.Core, *enemy.Enemy, *[]int) {
	c, _ := core.New(core.Opt{Seed: 1})
	c.Combat.SetPlayer(avatar.New(c, info.Point{}, 1))
	e := enemy.New(c, info.EnemyProfile{Level: 100, Resist: make(map[attributes.Element]float64), Pos: info.Coord{R: 1}})
	c.Combat.AddEnemy(e)
	c.Combat.DefaultTarget = e.Key()
	p := testhelper.DefaultProfile(keys.Sandrone, testhelper.TestWeaponKey)
	p.Base.Cons = 6
	idx, err := c.AddChar(p)
	if err != nil {
		t.Fatal(err)
	}
	c.Player.SetActive(idx)
	if err := c.Init(); err != nil {
		t.Fatal(err)
	}
	at := &[]int{}
	c.Events.Subscribe(event.OnEnemyDamage, func(args ...any) {
		if args[1].(*info.AttackEvent).Info.Abil == abil {
			*at = append(*at, c.F)
		}
	}, "cons-test")
	return c, e, at
}

// The C4 cannon lands 0.5s after the Stellar hit that calls it, once every 4s.
func TestC4CannonLandsHalfASecondLater(t *testing.T) {
	c, e, at := consCore(t, "Prismatic Resonance Cannon (C4)")
	want := []int{}
	for f := range 300 {
		c.F++
		c.Tick()
		if f == 10 || f == 200 || f == 260 {
			c.Events.Emit(event.OnEnemyDamage, e, &info.AttackEvent{Info: info.AttackInfo{ActorIndex: 0, Abil: "test", AttackTag: attacks.AttackTagDirectStellarConduct}}, 1.0, false)
			if f != 200 { // 190f after the first: still on cooldown
				want = append(want, c.F+30)
			}
		}
	}
	if !slices.Equal(*at, want) {
		t.Errorf("cannon lands at %v, want %v", *at, want)
	}
}

// The C6 Cluster Beam hits with the Decoding Power gain 9f after each beam, from the third beam on: 4 hits with her 6 beams.
func TestC6ClusterBeamFollowsTheGain(t *testing.T) {
	c, _, at := consCore(t, "Condensed Cluster Beam (C6)")
	beams := []int{}
	c.Events.Subscribe(event.OnEnemyDamage, func(args ...any) {
		if args[1].(*info.AttackEvent).Info.Abil == "Condensed Beam" {
			beams = append(beams, c.F)
		}
	}, "cons-test-beams")
	if err := c.Player.Exec(action.ActionCharge, keys.Sandrone, map[string]int{"hold": 520}); err != nil {
		t.Fatal(err)
	}
	for range 560 {
		c.F++
		c.Tick()
	}
	if len(beams) != 6 { // C1: 6 beams at most
		t.Fatalf("%d beams, want 6", len(beams))
	}
	want := []int{}
	for _, b := range beams[2:] {
		want = append(want, b+9)
	}
	if !slices.Equal(*at, want) {
		t.Errorf("beams at %v, cluster hits at %v, want %v", beams, *at, want)
	}
}
