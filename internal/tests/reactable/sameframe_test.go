package reactable_test

import (
	"slices"
	"testing"

	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/reactable"
)

func elementHit(ele attributes.Element, abil string) (info.AttackInfo, info.Snapshot, info.AttackPattern) {
	return info.AttackInfo{
		Abil:       abil,
		AttackTag:  attacks.AttackTagElementalArt,
		ICDTag:     attacks.ICDTagNone,
		ICDGroup:   attacks.ICDGroupDefault,
		Element:    ele,
		Durability: 25,
		FlatDmg:    1,
	}, info.Snapshot{CharLvl: 90}, combat.NewCircleHitOnTarget(info.Point{}, nil, 5)
}

// Two hits on one frame are dealt with one after the other: the second one meets the first one's element.
func TestSecondHitOfAFrameMeetsTheFirst(t *testing.T) {
	c, trgs := makeCore(1)
	if err := c.Init(); err != nil {
		t.Fatal(err)
	}
	reactions := 0
	for evt := event.ReactionEventStartDelim + 1; evt < event.ReactionEventEndDelim; evt++ {
		c.Events.Subscribe(evt, func(...any) { reactions++ }, "same-frame-test")
	}
	advanceCoreFrame(c)
	for _, ele := range []attributes.Element{attributes.Cryo, attributes.Electro} {
		ai, snap, ap := elementHit(ele, ele.String())
		c.QueueAttackWithSnap(ai, snap, ap, 0)
	}
	if reactions != 1 {
		t.Errorf("Cryo and Electro on one frame gave %d reactions, want 1", reactions)
	}
	for _, mod := range []info.ReactionModKey{info.ReactionModKeyCryo, info.ReactionModKeyElectro} {
		if left := trgs[0].GetAuraDurability(mod); left > info.ZeroDur {
			t.Errorf("%v is left with %v, want nothing", mod, left)
		}
	}
}

// The sixth Stellar Swirl sets the vortex off inside its own reaction: it uses up its share of the Cryo first, then the detonation leaves new Cryo.
func TestVortexAtSixStacksLeavesItsCryoAfterTheSwirl(t *testing.T) {
	c, trgs := makeCore(1)
	if err := c.Init(); err != nil {
		t.Fatal(err)
	}
	c.Flags.Custom[reactable.StellarSwirlEnableKey] = 1
	detonations := 0
	c.Events.Subscribe(event.OnStellarVortexDetonate, func(...any) { detonations++ }, "vortex-test")
	for range 6 {
		for _, ele := range []attributes.Element{attributes.Cryo, attributes.Anemo} {
			advanceCoreFrame(c)
			ai, snap, ap := elementHit(ele, ele.String())
			c.QueueAttackWithSnap(ai, snap, ap, 0)
		}
	}
	if detonations != 1 {
		t.Fatalf("six Stellar Swirls set off %d vortices, want 1", detonations)
	}
	if left := trgs[0].GetAuraDurability(info.ReactionModKeyCryo); left < 19.9 {
		t.Errorf("Cryo is at %v after the detonation, want 20", left)
	}
}

// A hit queued with QueueAttackLast on its own frame lands behind one that was planned for that frame.
func TestQueueAttackLastLandsBehindPlannedHits(t *testing.T) {
	c, _ := makeCore(1)
	if err := c.Init(); err != nil {
		t.Fatal(err)
	}
	var order []string
	c.Events.Subscribe(event.OnEnemyHit, func(args ...any) {
		if abil := args[1].(*info.AttackEvent).Info.Abil; abil == "planned" || abil == "summon" { // not the reaction they give
			order = append(order, abil)
		}
	}, "last-test")
	advanceCoreFrame(c)
	// the timer of a summon, started first, and a hit planned for the same frame
	c.Tasks.Add(func() {
		ai, _, ap := elementHit(attributes.Electro, "summon")
		c.QueueAttackLast(ai, ap)
	}, 30)
	ai, snap, ap := elementHit(attributes.Cryo, "planned")
	c.QueueAttackWithSnap(ai, snap, ap, 30)
	for range 31 {
		advanceCoreFrame(c)
	}
	if want := []string{"planned", "summon"}; !slices.Equal(order, want) {
		t.Errorf("hits landed as %v, want %v", order, want)
	}
}
