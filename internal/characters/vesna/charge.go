package vesna

import (
	"errors"

	"github.com/genshinsim/gcsim/internal/frames"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/info"
)

// Charged Attack before her own hit freeze: hit at 30f, two Wind Pinions at 32.5f in Armed for Action. Skill, Burst and swap open with the last of them, a Normal
// Attack at 56f.
var chargeFrames, chargeModeFrames []int

const chargeHitmark = 30

var chargePinions = []float64{32.5, 32.5}

func init() {
	chargeFrames = cancels(chargeHitmark, map[action.Action]int{action.ActionAttack: 56})
	chargeModeFrames = cancels(33, map[action.Action]int{action.ActionAttack: 56})
}

func (c *char) ChargeAttack(p map[string]int) (action.Info, error) {
	if c.afterTranspose {
		return action.Info{}, errors.New("vesna: no Charged Attack follows Windborne Sword: Transpose; play attack, charge")
	}
	c.startAction()
	mode := c.inMode()
	ai := info.AttackInfo{
		ActorIndex:       c.Index(),
		Abil:             "Charge",
		AttackTag:        attacks.AttackTagExtra,
		ICDTag:           attacks.ICDTagExtraAttack,
		ICDGroup:         attacks.ICDGroupDefault,
		StrikeType:       attacks.StrikeTypeSlash,
		Element:          attributes.Physical,
		Durability:       25,
		Mult:             charge[c.TalentLvlAttack()],
		HitlagHaltFrames: 0.03 * 60,
		HitlagFactor:     0.01,
	}
	if mode {
		ai.Element = attributes.Anemo
	}
	c.QueueCharTask(func() {
		c.Core.QueueAttack(ai, combat.NewCircleHitOnTarget(c.Core.Combat.PrimaryTarget(), nil, 2), 0, 0)
	}, chargeHitmark)
	f := chargeFrames
	if mode {
		f = chargeModeFrames
		c.queuePinions(chargePinions, float64(f[action.ActionSkill]))
	}

	return action.Info{
		Frames:          frames.NewAbilFunc(f),
		AnimationLength: f[action.InvalidAction],
		CanQueueAfter:   f[action.ActionSkill],
		State:           action.ChargeAttackState,
	}, nil
}
