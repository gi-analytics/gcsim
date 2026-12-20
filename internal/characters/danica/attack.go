package danica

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
	anchorHitmark = 0
	n3Second      = 5
	roughNormal   = 45
	anchorWill    = 25
	a4WillStack   = 25
)

var (
	anchorGap      = []int{34, 46, 25, 20} // to the next Normal; N4's entry is N4 -> Purge
	anchorHitlag   = []float64{0.02, 0.02, 0.02, 0.02}
	ordinaryHitlag = []float64{0.09, 0.1, 0.08, 0.12}
	anchorFrames   [][]int
	ordinaryFrames [][]int
	anchorCanQueue []int
	anchorMults    [][]float64
	ordinaryMults  [][]float64
)

const (
	caCyclicHitmark = 43
	caLength        = 72
)

func init() {
	anchorFrames = make([][]int, normalHitNum)
	ordinaryFrames = make([][]int, normalHitNum)
	anchorCanQueue = make([]int, normalHitNum)
	for i := range normalHitNum {
		anchorFrames[i] = frames.InitAbilSlice(roughNormal)
		if i < 3 {
			anchorFrames[i][action.ActionAttack] = anchorGap[i]
		} else {
			anchorFrames[i][action.ActionSkill] = anchorGap[i]
		}
		anchorCanQueue[i] = min(anchorGap[i], roughNormal)
		ordinaryFrames[i] = frames.InitAbilSlice(roughNormal)
		setLength(anchorFrames[i])
	}
	anchorMults = [][]float64{anchor1, anchor2, anchor3, anchor4}
	ordinaryMults = [][]float64{attack1, attack2, attack3, attack4}
}

func (c *char) Attack(p map[string]int) (action.Info, error) {
	if !c.alive() {
		return c.ordinaryAttack(), nil
	}
	// Maid: Cleaner: after s skips the Anchor chain starts at N(s+1)
	if c.cleaner && c.NormalCounter < c.skip {
		c.NormalCounter = c.skip
	}
	n := c.NormalCounter
	ai := info.AttackInfo{
		ActorIndex:         c.Index(),
		Abil:               fmt.Sprintf("Storm Anchor Normal %v", n+1),
		AttackTag:          attacks.AttackTagNormal,
		ICDTag:             attacks.ICDTagNormalAttack,
		ICDGroup:           attacks.ICDGroupDefault,
		StrikeType:         attacks.StrikeTypeBlunt,
		Element:            attributes.Electro,
		Durability:         25,
		Mult:               anchorMults[n][c.TalentLvlSkill()],
		HitlagHaltFrames:   anchorHitlag[n] * 60,
		HitlagFactor:       0.01,
		CanBeDefenseHalted: true,
		IsDeployable:       true, // durations already contain her hitlag
	}
	ap := combat.NewCircleHitOnTarget(c.Core.Combat.Player(), info.Point{Y: 1}, 3)
	gained := false
	will := func(a info.AttackCB) {
		// Will on the first hit of each Anchor attack (+25 per A4 stack)
		if gained || a.Target.Type() != info.TargettableEnemy || !c.alive() {
			return
		}
		gained = true
		gain := anchorWill
		if c.Base.Ascension >= 4 {
			gain += a4WillStack * c.a4Stacks
		}
		c.will = min(willMax, c.will+gain)
	}
	c.Core.QueueAttack(ai, ap, anchorHitmark, anchorHitmark, will)
	if n == 2 {
		c.Core.QueueAttack(ai, ap, anchorHitmark+n3Second, anchorHitmark+n3Second, will)
	}

	defer c.AdvanceNormalIndex()
	return action.Info{
		Frames:          frames.NewAttackFunc(c.Character, anchorFrames),
		AnimationLength: anchorFrames[n][action.InvalidAction],
		CanQueueAfter:   frames.AtkSpdAdjust(anchorCanQueue[n], c.Stat(attributes.AtkSpd)),
		State:           action.NormalAttackState,
	}, nil
}

func (c *char) ordinaryAttack() action.Info {
	n := c.NormalCounter
	ai := info.AttackInfo{
		ActorIndex:         c.Index(),
		Abil:               fmt.Sprintf("Normal %v", n),
		AttackTag:          attacks.AttackTagNormal,
		ICDTag:             attacks.ICDTagNormalAttack,
		ICDGroup:           attacks.ICDGroupDefault,
		StrikeType:         attacks.StrikeTypeBlunt,
		Element:            attributes.Physical,
		Durability:         25,
		Mult:               ordinaryMults[n][c.TalentLvlAttack()],
		HitlagHaltFrames:   ordinaryHitlag[n] * 60,
		HitlagFactor:       0.01,
		CanBeDefenseHalted: true,
		IsDeployable:       true, // the reference durations already contain her hitlag
	}
	ap := combat.NewCircleHitOnTarget(c.Core.Combat.Player(), info.Point{Y: 1}, 3)
	c.Core.QueueAttack(ai, ap, anchorHitmark, anchorHitmark)
	if n == 2 {
		c.Core.QueueAttack(ai, ap, anchorHitmark+n3Second, anchorHitmark+n3Second)
	}
	defer c.AdvanceNormalIndex()
	return action.Info{
		Frames:          frames.NewAttackFunc(c.Character, ordinaryFrames),
		AnimationLength: ordinaryFrames[n][action.InvalidAction],
		CanQueueAfter:   frames.AtkSpdAdjust(roughNormal, c.Stat(attributes.AtkSpd)),
		State:           action.NormalAttackState,
	}
}

// ChargeAttack: inside the C2 post-Entry window a 0.25s held Attack is the empowered Will to Purge.
// Without the Anchor it is the ordinary claymore spin (one Cyclic hit at 0.72s, 1.2s long). With the Anchor
// present it is refused (NextQueueItemIsValid).
func (c *char) ChargeAttack(p map[string]int) (action.Info, error) {
	if c.c2HoldReady() {
		return c.purge(true, c2Hold), nil
	}
	hits, ok := p["cyclic"]
	if !ok {
		hits = 1
	}
	ai := info.AttackInfo{
		ActorIndex:         c.Index(),
		Abil:               "Charged Attack Cyclic",
		AttackTag:          attacks.AttackTagExtra,
		ICDTag:             attacks.ICDTagExtraAttack,
		ICDGroup:           attacks.ICDGroupDefault,
		StrikeType:         attacks.StrikeTypeBlunt,
		Element:            attributes.Physical,
		Durability:         25,
		Mult:               chargeCyclic[c.TalentLvlAttack()],
		HitlagHaltFrames:   0.03 * 60,
		HitlagFactor:       0.01,
		CanBeDefenseHalted: true,
	}
	ap := combat.NewCircleHitOnTarget(c.Core.Combat.Player(), nil, 3)
	for i := range hits {
		c.Core.QueueAttack(ai, ap, caCyclicHitmark+i*30, caCyclicHitmark+i*30)
	}
	length := caLength + (hits-1)*30
	if p["final"] == 1 {
		ai.Abil = "Charged Attack Final"
		ai.Mult = chargeFinal[c.TalentLvlAttack()]
		ai.HitlagHaltFrames = 0.15 * 60
		c.Core.QueueAttack(ai, ap, length, length)
		length += 30
	}
	f := frames.InitAbilSlice(length)
	return action.Info{
		Frames:          frames.NewAbilFunc(f),
		AnimationLength: length,
		CanQueueAfter:   length,
		State:           action.ChargeAttackState,
	}, nil
}
