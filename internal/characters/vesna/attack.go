package vesna

import (
	"fmt"

	"github.com/genshinsim/gcsim/internal/frames"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/info"
)

const normalHitNum = 6

// Normal Attack frames before her own hit freezes: the first frame of the next Normal or Charged Attack and of everything else (Skill, Burst and swap open with
// the last hit or Wind Pinion), hit marks and Wind Pinion summons (frames from the press), and impact hitlag (halt seconds; factor 0.01, defense-halted).
// N3 and N4 follow the attack before them 0.01 into their clips, so their marks come 2.46f and 2.2f sooner.
var (
	attackFrames   [][]int
	attackChain    = []int{12, 31, 21, 27, 35, 49}
	attackRest     = []int{11, 18, 20, 21, 20, 29}
	attackHitmarks = [][]float64{{11}, {17.5}, {10.8 - 2.46, 21.6 - 2.46}, {22.8 - 2.2}, {19.8}, {28}}
	attackPinions  = [][]float64{{10.1}, {14.3}, {8.6 - 2.46, 21.2 - 2.46}, {18.3 - 2.2}, {12.3}, {0, 14.4, 28.8}}
	attackHitlag   = []float64{0.05, 0.05, 0.03, 0.02, 0.03, 0.08}
	attack         = [][]float64{attack1, attack2, attack3, attack4, attack5, attack6}
)

func init() {
	attackFrames = make([][]int, normalHitNum)
	for i := range normalHitNum {
		attackFrames[i] = cancels(attackRest[i], map[action.Action]int{action.ActionAttack: attackChain[i], action.ActionCharge: attackChain[i]})
	}
}

// Attack: Physical outside Armed for Action, Anemo with Wind Pinions in it. With C6, the first Normal inside the
// Transpose window is Windborne Sword: Transpose. Param n (1-6) plays that hit of the string.
func (c *char) Attack(p map[string]int) (action.Info, error) {
	c.startAction()
	if n, ok := p["n"]; ok {
		if n < 1 || n > normalHitNum {
			return action.Info{}, fmt.Errorf("vesna: attack n=%v, expected 1-%v", n, normalHitNum)
		}
		c.NormalCounter = n - 1
	}
	if c.NormalCounter == 0 && c.inTranspose() {
		// The press replaces N1; the string continues from N2.
		defer c.AdvanceNormalIndex()
		return c.transpose(), nil
	}

	n := c.NormalCounter
	mode := c.inMode()
	ai := info.AttackInfo{
		ActorIndex:         c.Index(),
		Abil:               fmt.Sprintf("Normal %v", n),
		AttackTag:          attacks.AttackTagNormal,
		ICDTag:             attacks.ICDTagNormalAttack,
		ICDGroup:           attacks.ICDGroupDefault,
		StrikeType:         attacks.StrikeTypeSlash,
		Element:            attributes.Physical,
		Durability:         25,
		Mult:               attack[n][c.TalentLvlAttack()],
		HitlagHaltFrames:   attackHitlag[n] * 60,
		HitlagFactor:       0.01,
		CanBeDefenseHalted: true,
	}
	if mode {
		ai.Element = attributes.Anemo
	}
	for _, mark := range attackHitmarks[n] {
		c.QueueCharTask(func() {
			c.Core.QueueAttack(ai, combat.NewCircleHitOnTarget(c.Core.Combat.PrimaryTarget(), nil, 2), 0, 0)
		}, frame(mark))
	}
	if mode {
		c.queuePinions(attackPinions[n], float64(attackRest[n]))
	}

	defer c.AdvanceNormalIndex()

	return action.Info{
		Frames:          frames.NewAttackFunc(c.Character, attackFrames),
		AnimationLength: attackFrames[n][action.InvalidAction],
		CanQueueAfter:   attackRest[n],
		State:           action.NormalAttackState,
	}, nil
}

// queuePinions: one Wind Pinion (+5 Sword Essence) per summon frame reached before the action ends, while the same
// Armed for Action lasts.
func (c *char) queuePinions(at []float64, length float64) {
	token := c.modeToken
	for _, f := range at {
		if f > length {
			continue
		}
		c.QueueCharTask(func() {
			if token != c.modeToken || !c.inMode() {
				return
			}
			c.addEssence(essencePinion)
			ai := info.AttackInfo{
				ActorIndex: c.Index(),
				Abil:       "Wind Pinion",
				AttackTag:  attacks.AttackTagElementalArt,
				ICDTag:     attacks.ICDTagVesnaMagicSword,
				ICDGroup:   attacks.ICDGroupVesnaMagicSword,
				StrikeType: attacks.StrikeTypeSlash,
				Element:    attributes.Anemo,
				Durability: 25,
				Mult:       pinion[c.TalentLvlSkill()],
			}
			c.Core.QueueAttackLast(ai, combat.NewCircleHitOnTarget(c.Core.Combat.PrimaryTarget(), nil, 2), c.particleCB)
		}, frame(f))
	}
}
