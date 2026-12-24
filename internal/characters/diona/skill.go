package diona

import (
	"github.com/genshinsim/gcsim/internal/frames"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/player/shield"
)

var (
	skillPressFrames []int
	skillHoldFrames  []int
)

const (
	skillPressHitmark = 5  // release
	skillHoldHitmark  = 29 // release

	// The Hold launches its paws wider than the Press, so they fly 7f longer: the first one lands at 41f (counted 41 / 41 / 40f).
	skillHoldFlight = 7
)

func init() {
	// counted in game, three trials each at 60 fps
	skillPressFrames = frames.InitAbilSlice(34) // Tap E -> E
	skillPressFrames[action.ActionAttack] = 33  // Tap E -> N1
	skillPressFrames[action.ActionBurst] = 33   // Tap E -> Q
	skillPressFrames[action.ActionDash] = 11    // Tap E -> D
	skillPressFrames[action.ActionJump] = 11    // Tap E -> J
	skillPressFrames[action.ActionSwap] = 16    // Tap E -> Swap

	skillHoldFrames = frames.InitAbilSlice(49) // Hold E -> E
	skillHoldFrames[action.ActionAttack] = 36  // Hold E -> N1
	skillHoldFrames[action.ActionBurst] = 37   // Hold E -> Q
	skillHoldFrames[action.ActionDash] = 31    // Hold E -> D
	skillHoldFrames[action.ActionJump] = 31    // Hold E -> J
	skillHoldFrames[action.ActionSwap] = 23    // Hold E -> Swap: the paws still leave at 29f
}

func (c *char) Skill(p map[string]int) (action.Info, error) {
	travel, ok := p["travel"]
	if !ok {
		travel = 10
	}
	c.skillTravel = travel
	if p["hold"] == 1 {
		return c.skillHold()
	}
	return c.skillPress()
}

func (c *char) makeParticleCB() info.AttackCBFunc {
	done := false
	return func(a info.AttackCB) {
		if a.Target.Type() != info.TargettableEnemy {
			return
		}
		if done {
			return
		}
		done = true
		if c.Core.Rand.Float64() < 0.8 {
			c.Core.QueueParticle(c.Base.Key.String(), 1, attributes.Cryo, c.ParticleDelay)
		}
	}
}

func (c *char) skillPress() (action.Info, error) {
	c.QueueCharTask(c.revelationOnSkill, revelationDelay)
	c.pawsPewPew(skillPressHitmark, c.skillTravel, pressPawDelays)
	c.QueueCharTask(func() {
		c.SetCD(action.ActionSkill, 360)
	}, skillPressHitmark)

	return action.Info{
		Frames:          frames.NewAbilFunc(skillPressFrames),
		AnimationLength: skillPressFrames[action.InvalidAction],
		CanQueueAfter:   skillPressFrames[action.ActionJump], // earliest cancel
		State:           action.SkillState,
	}, nil
}

func (c *char) skillHold() (action.Info, error) {
	c.QueueCharTask(c.revelationOnSkill, revelationDelay)
	c.pawsPewPew(skillHoldHitmark, c.skillTravel+skillHoldFlight, holdPawDelays)

	c.QueueCharTask(func() {
		c.SetCD(action.ActionSkill, 900)
	}, skillHoldHitmark)

	return action.Info{
		Frames:          frames.NewAbilFunc(skillHoldFrames),
		AnimationLength: skillHoldFrames[action.InvalidAction],
		CanQueueAfter:   skillHoldFrames[action.ActionSwap], // earliest cancel
		State:           action.SkillState,
	}, nil
}

// Frames each paw lands after the first one. The paws of a cast leave together, but every second kind of bullet waits 0.05s before it flies.
var (
	pressPawDelays = []int{0, 3}
	holdPawDelays  = []int{0, 0, 3, 3, 3}
	coopPawDelays  = []int{0, 3, 3}
)

func (c *char) pawsPewPew(f, travel int, delays []int) {
	pawCount := len(delays)
	bonus := 1.0
	if pawCount == 5 {
		bonus = 1.75 // bonus if firing off 5
	}
	shdHp := (pawShieldPer[c.TalentLvlSkill()]*c.MaxHP() + pawShieldFlat[c.TalentLvlSkill()]) * bonus
	shdHp *= 1 + c.c2BonusShield()
	skillSrc := c.Core.F
	// call back to generate shield on hit
	// note that each paw should only be able to trigger callback once (if hit multi target)
	// and that subsequent shield generation should increase duation only
	// TODO: need to look into maybe additional paw hits actually create "new" shields?
	pawCB := func(done bool) info.AttackCBFunc {
		return func(_ info.AttackCB) {
			if done {
				return
			}
			// make sure this is only triggered once
			done = true

			// check if shield already exists, if so then just update duration
			var shd *shield.Tmpl
			dur := int(pawDur[c.TalentLvlSkill()] * 60)
			exist := c.Core.Player.Shields.Get(shield.DionaSkill)

			if exist != nil {
				// update
				shd, _ = exist.(*shield.Tmpl)
				if shd.Src != skillSrc {
					shd.HP = shdHp
					shd.Src = skillSrc
					shd.Expires += dur
				}
				shd.Expires += dur
			} else {
				shd = &shield.Tmpl{
					ActorIndex: c.Index(),
					Target:     -1,
					Src:        skillSrc,
					ShieldType: shield.DionaSkill,
					Name:       "Icy Paws (Shield)",
					HP:         shdHp,
					Ele:        attributes.Cryo,
					Expires:    c.Core.F + dur, // 15 sec
				}
			}

			maxDur := c.Core.F + dur*5
			if shd.Expires > maxDur {
				shd.Expires = maxDur
			}
			// TODO: check that this is actually properly extending duration
			c.Core.Player.Shields.Add(shd)
		}
	}

	ai := info.AttackInfo{
		ActorIndex: c.Index(),
		Abil:       "Icy Paw",
		AttackTag:  attacks.AttackTagElementalArt,
		ICDTag:     attacks.ICDTagElementalArt,
		ICDGroup:   attacks.ICDGroupDefault,
		StrikeType: attacks.StrikeTypePierce,
		Element:    attributes.Cryo,
		Durability: 25,
		Mult:       paw[c.TalentLvlSkill()],
	}

	for _, delay := range delays {
		done := false
		cb := pawCB(done)
		c.Core.QueueAttack(
			ai,
			combat.NewCircleHit(
				c.Core.Combat.Player(),
				c.Core.Combat.PrimaryTarget(),
				nil,
				0.5,
			),
			0,
			travel+f-5+delay,
			cb,
			c.makeParticleCB(),
		)
	}
}
