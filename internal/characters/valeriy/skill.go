package valeriy

import (
	"math"

	"github.com/genshinsim/gcsim/internal/frames"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/core/player/shield"
	"github.com/genshinsim/gcsim/pkg/modifier"
)

const (
	skillLength   = 30
	skillHitmark  = 25
	skillCD       = 10 * 60
	shieldDur     = 18 * 60
	particleICD   = 18 // 0.3s
	particleCount = 3
	particleKey   = "valeriy-particle-icd"
	c2Key         = "valeriy-c2-em"

	burstLength  = 55
	burstHitmark = 44
	burstCD      = 15 * 60
	shellAbil    = "Thunderburst Shell"
	funnelStart  = 109.5 // the funnel starts 1s after it is created at 49.5f
	a1Life       = 750   // 12.5s
	shellFlight  = 0.15
	randomShellW = 8.0 / 30
)

var (
	skillFrames []int
	burstFrames []int
	// launch offsets (s) from the funnel start: 7 cycles of (0, 0.61, 1.22) every 2s, split by the 0.9s mark rule
	targetedShells = []float64{0, 1.22, 2.61, 4, 5.22, 6.61, 8, 9.22, 10.61, 12, 13.22}
	randomShells   = []float64{0.61, 2, 3.22, 4.61, 6, 7.22, 8.61, 10, 11.22, 12.61}
)

func init() {
	skillFrames = frames.InitAbilSlice(skillLength)
	burstFrames = frames.InitAbilSlice(burstLength)
}

// Skill: Skill DMG (independent 1U), +40 Momentum (x1.3 at C4; the first Skill of the sim x2.5 at C1) and a new
// Supercharged Shield (ATK ratio + flat, 18s, Electro). With C2 the Momentum this Skill puts over the maximum
// (up to 20) raises the new shield by 8% ATK per point, and the party gains 100 EM for 18s.
func (c *char) Skill(p map[string]int) (action.Info, error) {
	c.SetCD(action.ActionSkill, skillCD)
	if c.Base.Cons >= 2 {
		c.c2EM()
	}
	ai := info.AttackInfo{
		ActorIndex:       c.Index(),
		Abil:             "Active Defense: Bastion Charge",
		AttackTag:        attacks.AttackTagElementalArt,
		ICDTag:           attacks.ICDTagNone,
		ICDGroup:         attacks.ICDGroupDefault,
		StrikeType:       attacks.StrikeTypeDefault,
		Element:          attributes.Electro,
		Durability:       25,
		Mult:             skill[c.TalentLvlSkill()],
		HitlagHaltFrames: 0.02 * 60,
		HitlagFactor:     0.05,
	}
	c.QueueCharTask(func() {
		c.Core.QueueAttack(ai, combat.NewCircleHitOnTarget(c.Core.Combat.PrimaryTarget(), nil, 3), 0, 0, c.particleCB)
		amount := momentumSkill * c.efficiency()
		if c.Base.Cons >= 1 && c.firstSkill {
			amount *= c1FirstSkillMult
		}
		c.firstSkill = false
		over := c.gain(amount, false)
		c.shieldOverflow = 0
		if c.Base.Cons >= 2 {
			c.shieldOverflow = min(over, c2Overflow)
		}
		atk := c.TotalAtk()
		hp := shieldATK[c.TalentLvlSkill()]*atk + shieldFlat[c.TalentLvlSkill()] + c.shieldOverflow*c2ShieldAt*atk
		c.shield = &shield.Tmpl{
			ActorIndex: c.Index(),
			Target:     -1,
			Src:        c.Core.F,
			Name:       "Supercharged Shield",
			ShieldType: shield.ValeriySkill,
			Ele:        attributes.Electro,
			HP:         hp,
			Expires:    c.Core.F + shieldDur,
		}
		c.Core.Player.Shields.Add(c.shield)
	}, skillHitmark)
	c.QueueCharTask(c.openWindow, skillLength)

	return action.Info{
		Frames:          frames.NewAbilFunc(skillFrames),
		AnimationLength: skillLength,
		CanQueueAfter:   skillLength,
		State:           action.SkillState,
	}, nil
}

func (c *char) openWindow() {
	c.windowStart = c.Core.F
	c.windowEnd = c.Core.F + specialWindowLen
}

func (c *char) particleCB(a info.AttackCB) {
	if a.Target.Type() != info.TargettableEnemy || c.StatusIsActive(particleKey) {
		return
	}
	c.AddICD(particleKey, particleICD, false)
	c.Core.QueueParticle(c.Base.Key.String(), particleCount, attributes.Electro, c.ParticleDelay)
}

func (c *char) c2EM() {
	m := make([]float64, attributes.EndStatType)
	m[attributes.EM] = c2EM
	for _, char := range c.Core.Player.Chars() {
		char.AddStatMod(character.StatMod{
			Base:         modifier.NewBase(c2Key, c2Dur),
			AffectedStat: attributes.EM,
			Amount:       func() []float64 { return m },
		})
	}
}

// Burst: Skill DMG (independent 1U), opens the Mortar window at the end of the animation, and starts the funnel:
// Thunderburst Shells for 7 cycles and the A1 handler for 12.5s. Shells and the A1 handler are not delayed by
// Valeriy's hitlag.
func (c *char) Burst(p map[string]int) (action.Info, error) {
	c.a1Gained = 0
	ai := info.AttackInfo{
		ActorIndex: c.Index(),
		Abil:       "Focused Fire: Lightning Salvo",
		AttackTag:  attacks.AttackTagElementalBurst,
		ICDTag:     attacks.ICDTagNone,
		ICDGroup:   attacks.ICDGroupDefault,
		StrikeType: attacks.StrikeTypeDefault,
		Element:    attributes.Electro,
		Durability: 25,
		Mult:       burst[c.TalentLvlBurst()],
	}
	c.Core.QueueAttack(ai, combat.NewCircleHitOnTarget(c.Core.Combat.PrimaryTarget(), nil, 5), burstHitmark, burstHitmark)
	c.QueueCharTask(c.openWindow, burstLength)

	start := int(math.Round(funnelStart))
	c.Core.Tasks.Add(func() {
		c.a1Start = c.Core.F
		c.a1End = c.Core.F + a1Life
	}, start)
	shell := info.AttackInfo{
		ActorIndex: c.Index(),
		Abil:       shellAbil,
		AttackTag:  attacks.AttackTagElementalBurst,
		ICDTag:     attacks.ICDTagValeriyShell,
		ICDGroup:   attacks.ICDGroupValeriyShell,
		StrikeType: attacks.StrikeTypeDefault,
		Element:    attributes.Electro,
		Durability: 25,
		Mult:       shell[c.TalentLvlBurst()],
	}
	random := shell
	random.Abil = shellAbil + " (random point, expected)"
	random.ICDTag = attacks.ICDTagNone
	random.ICDGroup = attacks.ICDGroupDefault
	random.Durability = 0
	random.Mult = shell.Mult * randomShellW
	for _, t := range targetedShells {
		d := int(math.Round(funnelStart + (t+shellFlight)*60))
		c.Core.Tasks.Add(func() {
			c.Core.QueueAttackLast(shell, combat.NewCircleHitOnTarget(c.Core.Combat.PrimaryTarget(), nil, 3), c.c6Debuff)
		}, d)
	}
	for _, t := range randomShells {
		d := int(math.Round(funnelStart + (t+shellFlight)*60))
		c.Core.Tasks.Add(func() {
			c.Core.QueueAttackLast(random, combat.NewCircleHitOnTarget(c.Core.Combat.PrimaryTarget(), nil, 3))
		}, d)
	}

	c.ConsumeEnergy(5)
	c.SetCD(action.ActionBurst, burstCD)
	return action.Info{
		Frames:          frames.NewAbilFunc(burstFrames),
		AnimationLength: burstLength,
		CanQueueAfter:   burstLength,
		State:           action.BurstState,
	}, nil
}
