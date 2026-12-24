package mitya

import (
	"github.com/genshinsim/gcsim/internal/frames"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/info"
)

// Burst frames: the cast takes 90f, and every next action opens at 105.1f. The ability starts as the cast
// ends (burstCast); what it places strikes 0.38s later on the field clock.
var burstFrames []int

const (
	burstCast        = 90
	burstGadgetDelay = 23
	burstStateEnd    = 464 // the second clip ends by itself at 0.99
)

func init() {
	burstFrames = frames.InitAbilSlice(106)
}

// The hit scales on ATK and Elemental Mastery (EM part as flat damage, read at the hit) and creates 3 Beacons
// 0.15s apart.
func (c *char) Burst(p map[string]int) (action.Info, error) {
	c.burstMade = c.burstBeaconFrames(c.Core.F + burstCast + burstGadgetDelay)
	c.AddStatus(noOpeningKey, burstStateEnd-1, true)
	strike := func() {
		ai := info.AttackInfo{
			ActorIndex:       c.Index(),
			Abil:             "Analysis: Gradient Theory",
			AttackTag:        attacks.AttackTagElementalBurst,
			ICDTag:           attacks.ICDTagNone,
			ICDGroup:         attacks.ICDGroupDefault,
			StrikeType:       attacks.StrikeTypeDefault,
			Element:          attributes.Electro,
			Durability:       50,
			Mult:             burstAtk[c.TalentLvlBurst()],
			HitlagHaltFrames: 0.04 * 60,
			HitlagFactor:     0.01,
			IsDeployable:     true,
		}
		snap := c.Snapshot(&ai)
		ai.FlatDmg = snap.Stats[attributes.EM] * burstEM[c.TalentLvlBurst()]
		c.Core.QueueAttackWithSnap(ai, snap, combat.NewCircleHitOnTarget(c.Core.Combat.PrimaryTarget(), nil, 6), 0)
		c.createBeacon()
		for i := 1; i <= burstExtraBeacons; i++ {
			c.Core.Tasks.Add(c.createBeacon, i*burstBeaconGap)
		}
	}
	c.QueueCharTask(func() {
		c.burstMade = c.burstBeaconFrames(c.Core.F + burstGadgetDelay)
		// behind the Beacon timer's step of the same frame, like his other hits (strikeAt)
		c.Core.Tasks.Add(func() { c.Core.Tasks.Add(strike, 0) }, burstGadgetDelay)
	}, burstCast)

	c.ConsumeEnergy(5)
	c.SetCD(action.ActionBurst, 15*60)

	return action.Info{
		Frames:          frames.NewAbilFunc(burstFrames),
		AnimationLength: burstFrames[action.InvalidAction],
		CanQueueAfter:   burstFrames[action.InvalidAction],
		State:           action.BurstState,
	}, nil
}

// burstBeaconFrames: the frames on which a Burst that strikes at `hit` makes its Beacons.
func (c *char) burstBeaconFrames(hit int) []int {
	out := make([]int, 0, burstExtraBeacons+1)
	for i := 0; i <= burstExtraBeacons; i++ {
		out = append(out, hit+i*burstBeaconGap)
	}
	return out
}
