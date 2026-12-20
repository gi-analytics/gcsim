package vesna

import (
	"github.com/genshinsim/gcsim/internal/frames"
	"github.com/genshinsim/gcsim/pkg/core/action"
)

// For the Tsaritsa!: 98f; one Spirit Blade lands at 146f (the ability starts at 95f, then 0.3s strike delay and 0.55s
// flight). +30 Sword Essence in or out of Armed for Action and one Disciplinary Action stack.
var burstFrames []int

const (
	burstLength     = 98
	burstBladeFrame = 0.95*100 + (0.3+0.55)*60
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
