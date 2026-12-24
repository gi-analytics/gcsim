package sandrone

import (
	"github.com/genshinsim/gcsim/internal/frames"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/info"
)

var skillFrames []int

const skillParticleICDKey = "sandrone-particle-icd"

var prismShotFrames = []int{15, 30}

func init() {
	skillFrames = frames.InitAbilSlice(46) // E -> CA
	skillFrames[action.ActionAttack] = 10
	skillFrames[action.ActionBurst] = 6
	skillFrames[action.ActionDash] = 26
	skillFrames[action.ActionSwap] = 27
}

// When Sandrone starts hovering, if there are opponents nearby, she will also summon a Prismatic
// Resonance Cannon and fire 2 Prism Shots at any opponents who have yet to cool down, dealing Cryo
// DMG.
// Radiance: Stellar Glimmer: The second Prism Shot will instead deal Cryo DMG that is considered
// the corresponding Stellar Glimmer reaction DMG.
// When on the Tea Party Tactical Assault Hovermech, Sandrone will also elegantly and quietly repair
// Fagio, causing Decoding Power to swiftly decrease.
func (c *char) Skill(p map[string]int) (action.Info, error) {
	travel, ok := p["travel"]
	if !ok {
		travel = 10
	}

	// a waiting set to 100 happens now, before the A1 check and the 70 points
	if c.forceSrc >= 0 {
		c.fillDecode()
	}

	bonusMult := 1 + c.a1OnSkillBonusMult()

	// the shots are 0.25s apart (15f and 30f after the press), not on one frame
	for i, at := range prismShotFrames {
		c.QueueCharTask(func() {
			ai := info.AttackInfo{
				ActorIndex: c.Index(),
				Abil:       "Prism Shot",
				AttackTag:  attacks.AttackTagElementalArt,
				ICDTag:     attacks.ICDTagNone,
				ICDGroup:   attacks.ICDGroupDefault,
				StrikeType: attacks.StrikeTypeDefault,
				Element:    attributes.Cryo,
				Durability: 25,
				Mult:       skill[c.TalentLvlSkill()],
			}
			if i == len(prismShotFrames)-1 {
				c.toStellar(&ai, skillSSC[c.TalentLvlSkill()], skillSSw[c.TalentLvlSkill()])
				ai.Mult *= bonusMult
			}
			ap := combat.NewCircleHitOnTarget(c.Core.Combat.PrimaryTarget(), nil, 0.5)
			c.Core.QueueAttack(ai, ap, 0, travel, c.particleCB)
		}, at)
	}

	// Reduce by 70 on cast and then 10 every 0.1s
	// N1 / E can start at once; the Skill lasts until its 0.1s ticks have used the remaining Decoding Power (the last tick must land).
	// The Burst comes 6f after the press, or after one tick (7f) while Decoding Power is left. An attack press that starts a CA waits
	// until 25f (charge[n0=1]).
	drain := 0
	if left := c.decode - 700; left > 0 {
		drain = (left+99)/100*6 + 1
	}
	c.skillSrc = c.Core.F
	c.reduceDecode(700)
	// only queue up to 3 more times because thats how many ticks is needed to reduce to 0
	for i := range 3 {
		c.QueueCharTask(func() {
			if c.Core.Player.CurrentState() == action.SkillState {
				c.reduceDecode(100)
			}
		}, 0.1*60*(i+1))
	}

	c.SetCD(action.ActionSkill, 4*60)

	return action.Info{
		Frames: func(next action.Action) int {
			switch next {
			case action.ActionDash, action.ActionSwap, action.ActionJump:
				return max(drain, skillFrames[next])
			case action.ActionBurst:
				return max(skillFrames[next], min(drain, 7))
			}
			return drain
		},
		AnimationLength: skillFrames[action.InvalidAction],
		CanQueueAfter:   0, // earliest cancel
		State:           action.SkillState,
	}, nil
}

func (c *char) particleCB(a info.AttackCB) {
	if a.Target.Type() != info.TargettableEnemy {
		return
	}
	if c.StatusIsActive(skillParticleICDKey) {
		return
	}
	c.AddICD(skillParticleICDKey, 2.5*60, true)
	c.Core.QueueParticle(c.Base.Key.String(), 1, attributes.Cryo, c.ParticleDelay)
}
