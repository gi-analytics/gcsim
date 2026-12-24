package mitya

import (
	"github.com/genshinsim/gcsim/internal/frames"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/info"
)

// Skill frames (Tap and Hold). The lengths contain the hit's own hitlag (0.02s, 2f), which gcsim adds, so the tables hold
// 2f less.
var (
	skillTapFrames  []int
	skillHoldFrames []int
	switchFrames    []int
)

const (
	skillTapHitmark   = 29
	skillHoldHitmark  = 35
	skillHoldStateEnd = 58 // 12f + 46f
	skillHitlag       = 2
	skillCD           = 18 * 60
	particleICDKey    = "mitya-particle-icd"
	particleCount     = 5
	particleICDFrames = 30
)

func init() {
	skillTapFrames = frames.InitAbilSlice(60 - skillHitlag)
	skillHoldFrames = frames.InitAbilSlice(43 - skillHitlag)
	for _, a := range []action.Action{action.ActionDash, action.ActionJump, action.ActionWalk} {
		skillTapFrames[a] = 48 - skillHitlag // the library's authored Tap -> Dash
	}
	for _, a := range []action.Action{action.ActionAttack, action.ActionCharge, action.ActionSkill, action.ActionBurst} {
		skillTapFrames[a] = 23
		skillHoldFrames[a] = 54
	}
	// gcsim frees every action once AnimationLength has passed, so it has to cover the longest cancel.
	skillHoldFrames[action.InvalidAction] = 54
	switchFrames = frames.InitAbilSlice(0)
}

func (c *char) Skill(p map[string]int) (action.Info, error) {
	hold := p["hold"] > 0
	if !hold && c.switchWindow() {
		c.switchCore()
		return action.Info{
			Frames:          frames.NewAbilFunc(switchFrames),
			AnimationLength: switchFrames[action.InvalidAction],
			CanQueueAfter:   0,
			State:           action.SkillState,
		}, nil
	}

	ai := info.AttackInfo{
		ActorIndex:       c.Index(),
		Abil:             "Tap Skill",
		AttackTag:        attacks.AttackTagElementalArt,
		ICDTag:           attacks.ICDTagNone,
		ICDGroup:         attacks.ICDGroupDefault,
		StrikeType:       attacks.StrikeTypeDefault,
		Element:          attributes.Electro,
		Durability:       25,
		Mult:             skillTap[c.TalentLvlSkill()],
		HitlagHaltFrames: 0.02 * 60,
		HitlagFactor:     0.01,
	}
	hitmark, f := skillTapHitmark, skillTapFrames
	c.DeleteStatus(noOpeningKey)
	if hold {
		c.AddStatus(noOpeningKey, skillHoldStateEnd-1, true)
		ai.Abil = "Hold Skill"
		ai.AttackTag = attacks.AttackTagElementalArtHold
		ai.Mult = skillHold[c.TalentLvlSkill()]
		hitmark, f = skillHoldHitmark, skillHoldFrames
	}
	c.Core.QueueAttack(ai, combat.NewCircleHitOnTarget(c.Core.Combat.PrimaryTarget(), nil, 4), hitmark, hitmark, c.particleCB)
	c.QueueCharTask(func() { c.castCore(hold) }, hitmark)

	// A held Skill's cooldown starts with the Core.
	if hold {
		c.SetCDWithDelay(action.ActionSkill, skillCD, hitmark)
	} else {
		c.SetCD(action.ActionSkill, skillCD)
	}

	return action.Info{
		Frames:          frames.NewAbilFunc(f),
		AnimationLength: f[action.InvalidAction],
		CanQueueAfter:   min(hitmark, f[action.ActionAttack]),
		State:           action.SkillState,
	}, nil
}

func (c *char) particleCB(a info.AttackCB) {
	if a.Target.Type() != info.TargettableEnemy {
		return
	}
	if c.StatusIsActive(particleICDKey) {
		return
	}
	c.AddICD(particleICDKey, particleICDFrames, true)
	c.Core.QueueParticle(c.Base.Key.String(), particleCount, attributes.Electro, c.ParticleDelay)
}
