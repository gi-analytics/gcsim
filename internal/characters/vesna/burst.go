package vesna

import (
	"github.com/genshinsim/gcsim/internal/frames"
	"github.com/genshinsim/gcsim/pkg/core/action"
)

// For the Tsaritsa!: 128f; one Spirit Blade lands at 128f (the ability starts at 95f and creates the blade, which flies for 0.55s).
// +30 Sword Essence in or out of Armed for Action and one Disciplinary Action stack.
var burstFrames []int

const (
	burstLength     = 128
	burstBladeFrame = 0.95*100 + 0.55*60
)

func init() {
	burstFrames = frames.InitAbilSlice(burstLength)
}

func (c *char) Burst(p map[string]int) (action.Info, error) {
	c.startAction()
	c.addEssence(essenceBurst)
	c.gainStack()
	c.queueBlade(burstBladeFrame, bladeBurst, 0, c.stint)

	c.ConsumeEnergy(4)
	c.SetCD(action.ActionBurst, burstCD)

	return action.Info{
		Frames:          frames.NewAbilFunc(burstFrames),
		AnimationLength: burstFrames[action.InvalidAction],
		CanQueueAfter:   burstLength,
		State:           action.BurstState,
	}, nil
}
