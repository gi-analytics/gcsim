package valeriy

import (
	"fmt"

	"github.com/genshinsim/gcsim/internal/frames"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/info"
)

const (
	mortarAbil = "Direct-Fire Mortar: Point-Blank Bombardment"

	chargeHitmark    = 37
	chargeLength     = 48
	mortarHitmark    = 44
	mortarDirective  = 49 // the stacks are granted after the Mortar hit
	mortarLength     = 66
	specialWindowLen = 48 // 0.8s
)

var (
	attackHitmarks = []int{10, 11, 32}
	attackWalk     = []int{30, 28, 61}
	attackToNext   = []int{12, 16, 42}
	attackToCharge = []int{12, 16, 38}
	attackHitlag   = []float64{0.033, 0.033, 0.05}
	attackFrames   [][]int
	attackMults    [][]float64
	chargeFrames   []int
	mortarFrames   []int
)

func init() {
	attackFrames = make([][]int, normalHitNum)
	for i := range normalHitNum {
		attackFrames[i] = frames.InitAbilSlice(attackWalk[i])
		attackFrames[i][action.ActionAttack] = attackToNext[i]
		attackFrames[i][action.ActionCharge] = attackToCharge[i]
	}
	attackMults = [][]float64{attack1, attack2, attack3}
	chargeFrames = frames.InitAbilSlice(chargeLength)
	mortarFrames = frames.InitAbilSlice(mortarLength)
}

func (c *char) inWindow() bool {
	return c.Core.F >= c.windowStart && c.Core.F <= c.windowEnd
}

// Attack: inside the 0.8s window after the Skill / Burst animation with at least 40 Momentum the Normal Attack is
// the Mortar (the window closes). The Normal counter still advances so later Normals keep their position.
func (c *char) Attack(p map[string]int) (action.Info, error) {
	if c.inWindow() && c.momentum >= momentumMortarMin {
		c.windowEnd = -1
		defer c.AdvanceNormalIndex()
		return c.mortar(), nil
	}
	n := c.NormalCounter
	ai := info.AttackInfo{
		ActorIndex:         c.Index(),
		Abil:               fmt.Sprintf("Normal %v", n),
		AttackTag:          attacks.AttackTagNormal,
		ICDTag:             attacks.ICDTagNormalAttack,
		ICDGroup:           attacks.ICDGroupDefault,
		StrikeType:         attacks.StrikeTypeSlash,
		Element:            attributes.Physical,
		Durability:         25,
		Mult:               attackMults[n][c.TalentLvlAttack()],
		HitlagHaltFrames:   attackHitlag[n] * 60,
		HitlagFactor:       0.01,
		CanBeDefenseHalted: true,
	}
	ap := combat.NewCircleHitOnTarget(c.Core.Combat.Player(), info.Point{Y: 1}, 2)
	c.Core.QueueAttack(ai, ap, attackHitmarks[n], attackHitmarks[n])

	defer c.AdvanceNormalIndex()
	return action.Info{
		Frames:          frames.NewAttackFunc(c.Character, attackFrames),
		AnimationLength: attackFrames[n][action.InvalidAction],
		CanQueueAfter:   min(attackToNext[n], attackToCharge[n]),
		State:           action.NormalAttackState,
	}, nil
}

// ChargeAttack: with at least 40 Momentum it is the Mortar, otherwise the Physical Charged Attack.
func (c *char) ChargeAttack(p map[string]int) (action.Info, error) {
	if c.momentum >= momentumMortarMin {
		return c.mortar(), nil
	}
	ai := info.AttackInfo{
		ActorIndex:         c.Index(),
		Abil:               "Charged Attack",
		AttackTag:          attacks.AttackTagExtra,
		ICDTag:             attacks.ICDTagExtraAttack,
		ICDGroup:           attacks.ICDGroupDefault,
		StrikeType:         attacks.StrikeTypeSlash,
		Element:            attributes.Physical,
		Durability:         25,
		Mult:               charge[c.TalentLvlAttack()],
		HitlagHaltFrames:   0.07 * 60,
		HitlagFactor:       0.01,
		CanBeDefenseHalted: true,
	}
	c.Core.QueueAttack(ai, combat.NewCircleHitOnTarget(c.Core.Combat.Player(), info.Point{Y: 1}, 2.5), chargeHitmark, chargeHitmark)
	return action.Info{
		Frames:          frames.NewAbilFunc(chargeFrames),
		AnimationLength: chargeLength,
		CanQueueAfter:   chargeLength,
		State:           action.ChargeAttackState,
	}, nil
}

// mortar: Electro Charged Attack DMG (independent 1U). At the hit it consumes all Momentum (C1 Energy); the 15
// Offensive Directive stacks (18s) follow.
func (c *char) mortar() action.Info {
	ai := info.AttackInfo{
		ActorIndex:         c.Index(),
		Abil:               mortarAbil,
		AttackTag:          attacks.AttackTagExtra,
		ICDTag:             attacks.ICDTagNone,
		ICDGroup:           attacks.ICDGroupDefault,
		StrikeType:         attacks.StrikeTypeBlunt,
		Element:            attributes.Electro,
		Durability:         25,
		Mult:               mortar[c.TalentLvlAttack()],
		HitlagHaltFrames:   0.03 * 60,
		HitlagFactor:       0.01,
		CanBeDefenseHalted: true,
	}
	consumed := 0.0
	c.Core.Tasks.Add(func() {
		consumed = c.momentum
		c.momentum = 0
		c.Core.QueueAttack(ai, combat.NewCircleHitOnTarget(c.Core.Combat.PrimaryTarget(), nil, 3), 0, 0, c.c6Debuff)
		c.c1(consumed)
	}, mortarHitmark)
	c.Core.Tasks.Add(func() {
		c.stacks = directiveStacks
		c.directiveEnd = c.Core.F + directiveDur
		c.directiveConsumed = consumed
	}, mortarDirective)
	return action.Info{
		Frames:          frames.NewAbilFunc(mortarFrames),
		AnimationLength: mortarLength,
		CanQueueAfter:   mortarLength,
		State:           action.ChargeAttackState,
	}
}
