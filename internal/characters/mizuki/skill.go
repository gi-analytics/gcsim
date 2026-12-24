package mizuki

import (
	"github.com/genshinsim/gcsim/internal/frames"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/glog"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/modifier"
)

var skillFrames []int

const (
	skillHitmark                  = 2
	skillActivateDmgName          = "Aisa Utamakura Pilgrimage"
	skillActivateDmgRadius        = 5.5
	skillActivatePoise            = 30
	skillActivateDurability       = 25
	skillCd                       = 15 * 60
	skillParticleGenerations      = 4
	skillParticleGenerationIcd    = 0.5 * 60
	skillParticleGenerationIcdKey = "mizuki-particle-icd"
	cloudDmgName                  = "Dreamdrifter Continuous Attack"
	cloudPoise                    = 20
	cloudDurability               = 25
	cloudExplosionRadius          = 4
	cloudTravelTime               = 30
	cloudFirstHit                 = 24       // 0.4s after the press
	cloudDriverDur                = 4.8 * 60 // counted from the first launch (+2.5s per A1 extension): 14 clouds in a full float
	cloudHitInterval              = 45       // 45f (0.75s); upstream uses 44f
	cloudThinkInterval            = 15
	dreamDrifterStateKey          = "dreamdrifter-state"
	cloudDriverKey                = "mizuki-cloud-driver"
	dreamDrifterBuffRemover       = 42 // the Swirl bonus stays 0.7s after the state
	dreamDrifterBaseDuration      = 5 * 60
	dreamDrifterSwirlBuffKey      = "mizuki-swirl-buff"
	mizukiSwapOutKey              = "mizuki-exit"
)

func init() {
	skillFrames = frames.InitAbilSlice(50) // E -> E
	skillFrames[action.ActionBurst] = 34   // E -> Q
	skillFrames[action.ActionSwap] = 30    // E -> Swap
}

// Weaves memories of lovely dreams, entering a Dreamdrifter state where she floats above the ground, and dealing
// 1 instance of AoE Anemo DMG to nearby opponents.
//
// Dreamdrifter
//
//   - While in the Dreamdrifter state, Yumemizuki Mizuki will continuously drift forward, dealing AoE Anemo DMG to nearby
//     opponents at regular intervals.
//
//   - During this time, Yumemizuki Mizuki can control her direction of drift, and the pick-up distance of Yumemi Style
//     Special Snacks from the Elemental Burst Anraku Secret Spring Therapy will be increased.
//
//   - Increases the Swirl DMG that nearby party members deal based on Yumemizuki Mizuki's Elemental Mastery.
//
//     Dreamdrifter will end when Mizuki leaves the field or uses her Elemental Skill again.
func (c *char) Skill(p map[string]int) (action.Info, error) {
	// if used while in dreamDrifter state, cancel the state.
	if c.StatusIsActive(dreamDrifterStateKey) {
		c.cancelDreamDrifterState()
		return action.Info{
			Frames:          frames.NewAbilFunc(skillFrames),
			AnimationLength: skillFrames[action.InvalidAction],
			CanQueueAfter:   skillFrames[action.ActionSwap], // earliest cancel is swap
			State:           action.SkillState,
		}, nil
	}

	// Activation DMG
	activationAttack := info.AttackInfo{
		ActorIndex:   c.Index(),
		Abil:         skillActivateDmgName,
		AttackTag:    attacks.AttackTagElementalArt,
		ICDTag:       attacks.ICDTagNone,
		ICDGroup:     attacks.ICDGroupDefault,
		StrikeType:   attacks.StrikeTypeDefault,
		PoiseDMG:     skillActivatePoise,
		Element:      attributes.Anemo,
		Durability:   skillActivateDurability,
		Mult:         skill[c.TalentLvlSkill()],
		HitlagFactor: 0.05,
	}

	c.Core.QueueAttack(
		activationAttack,
		combat.NewCircleHitOnTarget(
			c.Core.Combat.Player(),
			nil,
			skillActivateDmgRadius,
		),
		0,
		skillHitmark,
		c.particleCB,
	)

	c.particleGenerationsRemaining = skillParticleGenerations

	if c.Base.Ascension >= 1 {
		c.dreamDrifterExtensionsRemaining = dreamDrifterExtensions
	}

	travel, ok := p["travel"]
	if !ok {
		c.cloudTravel = cloudTravelTime
	} else {
		c.cloudTravel = travel
		c.cloudTravel = max(c.cloudTravel, 0)
		c.cloudTravel = min(c.cloudTravel, 120)
	}

	skipTicks, ok := p["skip_ticks"]
	if ok {
		c.cloudSkipTicks = skipTicks
	} else {
		c.cloudSkipTicks = 0
	}

	c.applyDreamDrifterEffect()

	c.c2ShredTask(c.Core.F)

	// the cooldown starts with the press, before the activation hit, so with Sacrificial Fragments that hit can already reset it
	c.SetCD(action.ActionSkill, skillCd)

	return action.Info{
		Frames:          frames.NewAbilFunc(skillFrames),
		AnimationLength: skillFrames[action.InvalidAction],
		CanQueueAfter:   skillFrames[action.ActionSwap], // earliest cancel is swap
		State:           action.SkillState,
	}, nil
}

func (c *char) applyDreamDrifterEffect() {
	// a new state replaces the drivers of the last one, with the mark that hangs on them
	c.leftAfterDrift = false
	c.DeleteStatus(dreamDrifterBuffKey)
	// a status still counts on its last frame: when the 5s are over she can attack again
	c.AddStatus(dreamDrifterStateKey, dreamDrifterBaseDuration-1, true)

	c.startCloudAttacks()
}

func (c *char) skillInit() {
	for _, char := range c.Core.Player.Chars() {
		char.AddReactBonusMod(character.ReactBonusMod{
			Base: modifier.NewBase(dreamDrifterSwirlBuffKey, -1),
			Amount: func(ai info.AttackInfo) float64 {
				if !c.driftedWithin(dreamDrifterBuffRemover) {
					return 0
				}
				// These flags imply AOE Swirl, in which case this Swirl DMG bonus does not apply because
				// it was calculated in a prior call of this callback. In these cases the other reaction bonuses
				// apply instead (e.g. Melt DMG Bonus, Aggravate DMG Bonus, etc.)
				if ai.Amped || ai.Catalyzed {
					return 0
				}
				switch ai.AttackTag {
				case attacks.AttackTagSwirlCryo,
					attacks.AttackTagSwirlElectro,
					attacks.AttackTagSwirlHydro,
					attacks.AttackTagSwirlPyro:
					return swirlDMG[c.TalentLvlSkill()] * c.Stat(attributes.EM) * 0.01
				case attacks.AttackTagDirectStellarSwirl,
					attacks.AttackTagReactionStellarSwirl:
					return stellarSwirlDMG[c.TalentLvlSkill()] * c.Stat(attributes.EM) * 0.01
				default:
					return 0
				}
			},
		})
	}

	// Remove the dreamDrifter state when she leaves the field
	c.Core.Events.Subscribe(event.OnCharacterSwap, func(args ...any) {
		prev := args[0].(int)

		if prev != c.Index() {
			return
		}
		if c.StatusIsActive(dreamDrifterStateKey) {
			c.cancelDreamDrifterState()
		} else {
			c.leftAfterDrift = true
		}
		c.cloudSrc = -1 // the cloud driver can outlast Dreamdrifter by a moment
	}, mizukiSwapOutKey)
}

func (c *char) startCloudAttacks() {
	c.cloudAttack = info.AttackInfo{
		ActorIndex:   c.Index(),
		Abil:         cloudDmgName,
		AttackTag:    attacks.AttackTagElementalArt,
		ICDTag:       attacks.ICDTagElementalArt,
		ICDGroup:     attacks.ICDGroupMizukiSkill,
		StrikeType:   attacks.StrikeTypeDefault,
		PoiseDMG:     cloudPoise,
		Element:      attributes.Anemo,
		Durability:   cloudDurability,
		Mult:         cloudDMG[c.TalentLvlSkill()],
		HitlagFactor: 0.05,
	}

	// The launches follow the cloud driver's own duration, not Dreamdrifter's.
	c.cloudSrc = c.Core.F
	c.AddStatus(cloudDriverKey, cloudFirstHit+cloudDriverDur, true)
	c.cloudTask(c.cloudSrc, cloudFirstHit)
	c.revelationShareEM(c.cloudSrc)
}

// Generates up to 4 particles on each E DMG either on activation or cloud.
func (c *char) particleCB(a info.AttackCB) {
	if a.Target.Type() != info.TargettableEnemy {
		return
	}

	if c.StatusIsActive(skillParticleGenerationIcdKey) {
		return
	}

	if c.particleGenerationsRemaining > 0 {
		c.AddICD(skillParticleGenerationIcdKey, skillParticleGenerationIcd, false)
		c.particleGenerationsRemaining--
		c.Core.QueueParticle(c.Base.Key.String(), 1, attributes.Anemo, c.ParticleDelay)
	}
}

func (c *char) cancelDreamDrifterState() {
	c.DeleteStatus(dreamDrifterStateKey)
	c.driftCancelF = c.Core.F
	c.cloudSrc = -1

	c.Core.Log.NewEvent("DreamDrifter effect cancelled", glog.LogCharacterEvent, c.Index())
}

func (c *char) cloudTask(src, hitmark int) {
	if c.Core.Combat.Debug {
		c.Core.Log.NewEvent("cloud task", glog.LogCharacterEvent, c.Index()).
			Write("travel", c.cloudTravel).
			Write("skip_ticks", c.cloudSkipTicks)
	}
	c.QueueCharTask(func() {
		if c.cloudSrc != src {
			return
		}
		if !c.StatusIsActive(cloudDriverKey) {
			return
		}
		if c.cloudSkipTicks > 0 {
			c.cloudTask(src, cloudThinkInterval*c.cloudSkipTicks)
			c.cloudSkipTicks = 0
			return
		}
		c.c1Mark()
		// each cloud reads live stats, no snapshot at the press
		c.Core.QueueAttack(
			c.cloudAttack,
			combat.NewCircleHitOnTarget(c.Core.Combat.PrimaryTarget(), nil, cloudExplosionRadius),
			c.cloudTravel,
			c.cloudTravel,
			c.particleCB,
		)
		c.cloudTask(src, cloudHitInterval)
	}, hitmark)
}
