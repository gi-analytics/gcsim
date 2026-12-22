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

// Charged Attack: 50f before hitlag (every next action), hit at 30f, two Wind Pinions at 32.5f in Armed for Action.
var chargeFrames []int

const (
	chargeLength  = 50
	chargeHitmark = 30
)

var chargePinions = []float64{32.5, 32.5}

func init() {
	chargeFrames = frames.InitAbilSlice(chargeLength)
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
	c.Core.QueueAttack(ai, combat.NewCircleHitOnTarget(c.Core.Combat.PrimaryTarget(), nil, 2), chargeHitmark, chargeHitmark)
	if mode {
		c.queuePinions(chargePinions, chargeLength)
	}

	return action.Info{
		Frames:          frames.NewAbilFunc(chargeFrames),
		AnimationLength: chargeFrames[action.InvalidAction],
		CanQueueAfter:   chargeLength,
		State:           action.ChargeAttackState,
	}, nil
}
