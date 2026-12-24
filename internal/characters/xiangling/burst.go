package xiangling

import (
	"fmt"

	"github.com/genshinsim/gcsim/internal/frames"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/info"
)

var (
	burstFrames   []int
	burstHitmarks = []int{18, 33, 57} // initial 3 hits
	burstRadius   = []float64{2.5, 2.5, 3}
)

const (
	// The spins keep the stats of this frame. Tested in game with Bennett's Burst (149 takes): a buff that arrives up to
	// 40-46f after the cast counts, from 43-47f on it does not; the KQM library has it at 46f.
	burstSnapshot = 46
	burstStart    = 56 // first spin
)

func init() {
	burstFrames = frames.InitAbilSlice(80)
	burstFrames[action.ActionSwap] = 79
}

func (c *char) Burst(p map[string]int) (action.Info, error) {
	for i := range pyronadoInitial {
		initialHit := info.AttackInfo{
			Abil:               fmt.Sprintf("Pyronado Hit %v", i+1),
			ActorIndex:         c.Index(),
			AttackTag:          attacks.AttackTagElementalBurst,
			ICDTag:             attacks.ICDTagElementalBurst,
			ICDGroup:           attacks.ICDGroupDefault,
			StrikeType:         attacks.StrikeTypeDefault,
			Element:            attributes.Pyro,
			Durability:         25,
			HitlagHaltFrames:   0.03 * 60,
			HitlagFactor:       0.01,
			CanBeDefenseHalted: true,
			Mult:               pyronadoInitial[i][c.TalentLvlBurst()],
		}
		radius := burstRadius[i]
		c.QueueCharTask(func() {
			c.Core.QueueAttack(initialHit, combat.NewCircleHitOnTarget(c.Core.Combat.Player(), nil, radius), 0, 0)
		}, burstHitmarks[i])
	}

	burstHit := info.AttackInfo{
		Abil:       "Pyronado",
		ActorIndex: c.Index(),
		AttackTag:  attacks.AttackTagElementalBurst,
		ICDTag:     attacks.ICDTagNone,
		ICDGroup:   attacks.ICDGroupDefault,
		StrikeType: attacks.StrikeTypeDefault,
		Element:    attributes.Pyro,
		Durability: 25,
		Mult:       pyronadoSpin[c.TalentLvlBurst()],
	}

	maxDuration := 10 * 60
	if c.Base.Cons >= 4 {
		maxDuration = 14 * 60
	}

	// stats of the spins; should be affected by hitlag
	var snap info.Snapshot
	c.QueueCharTask(func() {
		snap = c.Snapshot(&burstHit)
		// add an effect to end of duration to increase pyro dmg by 15% if c6
		if c.Base.Cons >= 6 {
			c.c6(maxDuration)
		}
	}, burstSnapshot)

	// approx 73 frames per cycle
	// max is either 10s or 14s, plus animation
	c.QueueCharTask(func() {
		c.Core.Status.Add("xianglingburst", maxDuration)
		for delay := 0; delay <= maxDuration; delay += 73 { // first hit 1f before the 3rd initial hit
			// TODO: proper hitbox
			c.Core.Tasks.Add(func() {
				c.Core.QueueAttackWithSnap(
					burstHit,
					snap,
					combat.NewCircleHitOnTarget(c.Core.Combat.Player(), nil, 2.5),
					0,
				)
			}, delay)
		}
	}, burstStart)

	// add cooldown to sim
	c.SetCDWithDelay(action.ActionBurst, 20*60, 18)
	// use up energy
	c.ConsumeEnergy(24)

	return action.Info{
		Frames:          frames.NewAbilFunc(burstFrames),
		AnimationLength: burstFrames[action.InvalidAction],
		CanQueueAfter:   burstFrames[action.ActionSwap], // earliest cancel
		State:           action.BurstState,
	}, nil
}
