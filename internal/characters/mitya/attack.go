package mitya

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
	attackFrames   [][]int
	attackHitmarks = []int{18, 19, 31}
	attackToNext   = []int{29, 31, 48}
	attackToCharge = []int{30, 31, 48}
	attackRun      = []int{46, 51, 59}
	// N -> Gradient Detonation: the first whole frame after the hit; attackToCharge is the plain CA's gate.
	attackToGradient = []int{18, 19, 31}
)

const normalHitNum = 3

func init() {
	attackFrames = make([][]int, normalHitNum)
	for i := range normalHitNum {
		attackFrames[i] = frames.InitAbilSlice(attackRun[i])
		attackFrames[i][action.ActionAttack] = attackToNext[i]
		attackFrames[i][action.ActionCharge] = attackToCharge[i]
	}
}

func (c *char) Attack(p map[string]int) (action.Info, error) {
	ai := info.AttackInfo{
		ActorIndex: c.Index(),
		Abil:       fmt.Sprintf("Normal %v", c.NormalCounter),
		AttackTag:  attacks.AttackTagNormal,
		ICDTag:     attacks.ICDTagNormalAttack,
		ICDGroup:   attacks.ICDGroupDefault,
		StrikeType: attacks.StrikeTypeDefault,
		Element:    attributes.Electro,
		Durability: 25,
		Mult:       attack[c.NormalCounter][c.TalentLvlAttack()],
	}
	hit := attackHitmarks[c.NormalCounter]
	c.Core.QueueAttack(ai, combat.NewCircleHitOnTarget(c.Core.Combat.PrimaryTarget(), nil, 1), hit, hit)

	defer c.AdvanceNormalIndex()

	n, normal := c.NormalCounter, frames.NewAttackFunc(c.Character, attackFrames)
	return action.Info{
		Frames: func(next action.Action) int {
			// checked at the cut, not at the Normal's press
			if next == action.ActionCharge && c.gradientReady() {
				return attackToGradient[n]
			}
			return normal(next)
		},
		AnimationLength: attackFrames[c.NormalCounter][action.InvalidAction],
		CanQueueAfter:   hit,
		State:           action.NormalAttackState,
	}, nil
}
