package vodyanitsa

import (
	"github.com/genshinsim/gcsim/internal/frames"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/modifier"
	"github.com/genshinsim/gcsim/pkg/reactable"
)

const (
	skillLength  = 56
	fireFrame    = 32 // the Song starts and the cooldown runs from here
	castHit      = 37
	firstHorn    = 225
	hornInterval = 180 // 3s
	hornBullet   = 12  // each Horn's bullet is made 0.2s before its hit; a recast before that cancels it
	healStart    = 12  // first heal 0.2s + 1.5s after the Song starts
	healInterval = 90
	songDur      = 16 * 60
	skillCD      = 16 * 60

	particleKey   = "vodyanitsa-particle-icd"
	particleICD   = 12 // 0.2s
	particleCount = 1

	shredKey   = "vodyanitsa-res-shred"
	shredValue = -0.3
	shredDur   = 6 * 60

	burstLength  = 98
	burstHitmark = 93
	burstCD      = 15 * 60
)

var (
	skillFrames []int
	burstFrames []int
)

func init() {
	skillFrames = frames.InitAbilSlice(skillLength)
	burstFrames = frames.InitAbilSlice(burstLength)
}

func (c *char) songDuration() int {
	if c.Base.Cons >= 2 {
		return songDur + c2Song
	}
	return songDur
}

// The cast and every Horn share one element cooldown (tag Elemental Skill, default group: 3 hits / 2.5s), so a recast that lands
// within 2.5s of the last Horn applies no Hydro with its cast hit.
func (c *char) skillHit(abil string, mult float64) info.AttackInfo {
	return info.AttackInfo{
		ActorIndex: c.Index(),
		Abil:       abil,
		AttackTag:  attacks.AttackTagElementalArt,
		ICDTag:     attacks.ICDTagElementalArt,
		ICDGroup:   attacks.ICDGroupDefault,
		StrikeType: attacks.StrikeTypeDefault,
		Element:    attributes.Hydro,
		Durability: 25,
		Mult:       mult,
		UseHP:      true,
	}
}

// Skill (tap): the cast hit, then the Song of Ages Past from the ability fire.
func (c *char) Skill(p map[string]int) (action.Info, error) {
	c.SetCDWithDelay(action.ActionSkill, skillCD, fireFrame)
	c.Core.Tasks.Add(c.startSong, fireFrame)
	return action.Info{
		Frames:          frames.NewAbilFunc(skillFrames),
		AnimationLength: skillLength,
		CanQueueAfter:   skillLength,
		State:           action.SkillState,
	}, nil
}

func (c *char) startSong() {
	dur := c.songDuration()
	c.songEnd = c.Core.F + dur
	c.songToken++
	token := c.songToken

	if c.Base.Ascension >= 1 {
		c.Core.Flags.Custom[reactable.StellarSwirlRadianceExtraKey] = a1RadianceExtra
		c.Core.Flags.Custom[reactable.StellarSwirlRadianceExtraUntilKey] = float64(c.songEnd)
		c.convertVortex()
	}
	if c.Base.Ascension >= 4 {
		c.Core.Tasks.Add(func() {
			c.lead = a4Lead
			c.chorus = a4Chorus
			c.stacksEnd = c.Core.F + a4Duration
		}, a4StartDiff)
	}

	cast := c.skillHit("Rechitativ: Sonorous Dawn", skill[c.TalentLvlSkill()])
	c.Core.QueueAttack(cast, combat.NewCircleHitOnTarget(c.Core.Combat.PrimaryTarget(), nil, 4), castHit-fireFrame, castHit-fireFrame, c.skillCB)

	for k := 1; k*hornInterval <= dur; k++ {
		bullet := firstHorn - fireFrame - hornBullet + (k-1)*hornInterval
		c.Core.Tasks.Add(func() {
			if token != c.songToken {
				return
			}
			c.Core.Tasks.Add(c.horn, hornBullet)
		}, bullet)
	}
	for k := 1; healStart+k*healInterval <= dur; k++ {
		c.Core.Tasks.Add(func() {
			if token != c.songToken {
				return
			}
			c.songHeal()
		}, healStart+k*healInterval)
	}
}

func (c *char) horn() {
	if c.Base.Cons >= 2 {
		c.c2End = c.Core.F + c2Dur
	}
	ai := c.skillHit("Horn of Spring's Call", horn[c.TalentLvlSkill()])
	c.Core.QueueAttack(ai, combat.NewCircleHitOnTarget(c.Core.Combat.PrimaryTarget(), nil, 3), 0, 0, c.skillCB)
}

// skillCB: each Skill / Horn hit lowers the enemy's Hydro and Cryo RES by 30% for 6s and makes 1 Hydro particle
// (0.2s ICD).
func (c *char) skillCB(a info.AttackCB) {
	e, ok := a.Target.(*enemy.Enemy)
	if !ok {
		return
	}
	e.AddResistMod(info.ResistMod{Base: modifier.NewBaseWithHitlag(shredKey+"-hydro", shredDur), Ele: attributes.Hydro, Value: shredValue})
	e.AddResistMod(info.ResistMod{Base: modifier.NewBaseWithHitlag(shredKey+"-cryo", shredDur), Ele: attributes.Cryo, Value: shredValue})
	if c.StatusIsActive(particleKey) {
		return
	}
	c.AddICD(particleKey, particleICD, false)
	c.Core.QueueParticle(c.Base.Key.String(), particleCount, attributes.Hydro, c.ParticleDelay)
}

// songHeal: flat + % of her Max HP on the active character. C4: a target below 40% HP gets x1.5; otherwise she
// gains a +20% Max HP stack for 6s (max 3). C1: the heal keeps the party ATK handler alive.
func (c *char) songHeal() {
	target := c.Core.Player.ActiveChar()
	low := c.Base.Cons >= 4 && target.CurrentHPRatio() < c4Low
	scale := 1.0
	msg := "Song of Ages Past"
	if low {
		scale += c4Heal
		msg += " (C4 low HP)"
	}
	c.Core.Player.Heal(info.HealInfo{
		Caller:  c.Index(),
		Target:  target.Index(),
		Message: msg,
		Src:     (healFlat[c.TalentLvlSkill()] + healHP[c.TalentLvlSkill()]*c.MaxHP()) * scale,
		Bonus:   c.Stat(attributes.Heal),
	})
	c1WasAlive := c.Base.Cons >= 1 && c.c1Alive()
	if c.Base.Cons >= 4 && !low {
		c.addC4Stack()
		if c1WasAlive {
			c.c1ThinkNow()
		}
		c.Core.Tasks.Add(func() {
			if c.Base.Cons >= 1 && c.c1Alive() {
				c.c1ThinkNow()
			}
		}, c4Dur)
	}
	if c.Base.Cons >= 1 {
		c.c1Heal()
	}
}

// Burst: one Hydro 2U hit on Max HP, x(1 + bonus) while the Song lasts at the hit.
func (c *char) Burst(p map[string]int) (action.Info, error) {
	c.Core.Tasks.Add(func() {
		mult := burst[c.TalentLvlBurst()]
		abil := "Koda: Sink With Thee"
		if c.song() {
			mult *= 1 + songBonus[c.TalentLvlBurst()]
			abil += " (Song)"
		}
		ai := info.AttackInfo{
			ActorIndex: c.Index(),
			Abil:       abil,
			AttackTag:  attacks.AttackTagElementalBurst,
			ICDTag:     attacks.ICDTagElementalBurst,
			ICDGroup:   attacks.ICDGroupDefault,
			StrikeType: attacks.StrikeTypeDefault,
			Element:    attributes.Hydro,
			Durability: 50,
			Mult:       mult,
			UseHP:      true,
		}
		c.Core.QueueAttack(ai, combat.NewCircleHitOnTarget(c.Core.Combat.PrimaryTarget(), nil, 6), 0, 0)
	}, burstHitmark)

	c.ConsumeEnergy(5)
	c.SetCD(action.ActionBurst, burstCD)
	return action.Info{
		Frames:          frames.NewAbilFunc(burstFrames),
		AnimationLength: burstLength,
		CanQueueAfter:   burstLength,
		State:           action.BurstState,
	}, nil
}
