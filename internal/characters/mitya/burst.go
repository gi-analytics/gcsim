package mitya

import (
	"github.com/genshinsim/gcsim/internal/frames"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/info"
)

var burstFrames []int

const burstHitmark = 58

func init() {
	burstFrames = frames.InitAbilSlice(96)
}

// The hit scales on ATK and Elemental Mastery (EM part as flat damage, read at the hit) and creates 3 Beacons
// 0.15s apart.
func (c *char) Burst(p map[string]int) (action.Info, error) {
	c.QueueCharTask(func() {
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
	}, burstHitmark)

	c.ConsumeEnergy(5)
	c.SetCD(action.ActionBurst, 15*60)

	return action.Info{
		Frames:          frames.NewAbilFunc(burstFrames),
		AnimationLength: burstFrames[action.InvalidAction],
		CanQueueAfter:   burstHitmark,
		State:           action.BurstState,
	}, nil
}
