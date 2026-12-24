package vesna

import (
	"github.com/genshinsim/gcsim/internal/frames"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/info"
)

// Frames from the press until what follows can start. The hit freezes of her own blades come on top.
var (
	artFrames []int
	lvFrames  [3][]int
)

const (
	skillHit  = 26
	lv3Length = 68 // the mode also ends here after the last Lv. 3

	// hit freezes, seconds at factor 0.01: struck by her own animation, so they hold her too
	lv2Halt             = 0.03
	lv3Halt             = 0.03
	transposeStrikeHalt = 0.04
	transposeBladeHalt  = 0.03

	// Windborne Sword hit frames from the press.
	lv1Hit      = 4.8
	lv2Hit      = 14.0
	lv2BladeHit = 44.0
	lv3FinalHit = 60.0

	// C6 Windborne Sword: Transpose (72f clip): the Spirit Blade form is picked at 2.88f, the strike lands at 11f and the
	// blade at 33f; the action ends at 43.2f. Strike 150% ATK, blade 200% ATK.
	transposeWindow     = 5 * 60
	transposeSwitch     = 0.04 * 72
	transposeStrike     = 11.0
	transposeBlade      = 33.0
	transposeLength     = 0.6 * 72
	transposeStrikeMult = 1.5
	transposeBladeMult  = 2.0
)

var (
	lv3BladeHits    = []float64{21.6, 28.2, 34.8, 41.4}
	transposePinion = []float64{7.2, 36, 36}
)

func init() {
	artFrames = cancels(26, map[action.Action]int{action.ActionSwap: 39})
	lvFrames = [3][]int{cancels(23, map[action.Action]int{action.ActionSwap: 24}), cancels(38, map[action.Action]int{action.ActionSwap: 40}), cancels(lv3Length, nil)}
}

func (c *char) Skill(p map[string]int) (action.Info, error) {
	c.startAction()
	if c.inTranspose() {
		return c.transpose(), nil
	}
	f := artFrames
	if c.inMode() {
		c.windborne()
		f = lvFrames[c.level-1]
	} else {
		c.artOfVictory()
	}
	return action.Info{
		Frames:          frames.NewAbilFunc(f),
		AnimationLength: f[action.InvalidAction],
		CanQueueAfter:   f[action.ActionSkill],
		State:           action.SkillState,
	}, nil
}

// artOfVictory enters Armed for Action for 15s (+60 Sword Essence; Essence from an earlier Burst is kept).
func (c *char) artOfVictory() {
	c.SetCD(action.ActionSkill, skillCD)
	c.stacks = nil
	if c.Base.Cons >= 2 && c.Base.Ascension >= 1 {
		for range a1MaxStacks {
			c.stacks = append(c.stacks, c.Core.F+a1StackDuration)
		}
	}
	c.modeEnd = c.Core.F + modeDuration
	c.level = 0
	c.lv3 = 0
	c.addEssence(essenceSkill)
	c.firstFree = c.Base.Cons >= 1
	c.modeToken++
	token := c.modeToken
	c.Core.Tasks.Add(func() {
		if token == c.modeToken {
			c.exitMode()
		}
	}, modeDuration)

	ai := info.AttackInfo{
		ActorIndex: c.Index(),
		Abil:       "The Art of Victory",
		AttackTag:  attacks.AttackTagElementalArt,
		ICDTag:     attacks.ICDTagNone,
		ICDGroup:   attacks.ICDGroupDefault,
		StrikeType: attacks.StrikeTypeSlash,
		Element:    attributes.Anemo,
		Durability: 25,
		Mult:       skillDmg[c.TalentLvlSkill()],
	}
	c.Core.QueueAttack(ai, combat.NewCircleHitOnTarget(c.Core.Combat.PrimaryTarget(), nil, 3), skillHit, skillHit, c.particleCB)
}

// windborne: a Windborne Sword press in Armed for Action, levelling 1 -> 3. C1: the first highest-level use after
// each entry is free.
func (c *char) windborne() {
	if c.freeLv3() {
		c.firstFree = false
	} else {
		c.essence -= essenceCost
	}
	c.level = min(c.level+1, 3)
	c.gainStack()

	strike := func(abil string, mult []float64, at, halt float64) {
		ai := info.AttackInfo{
			ActorIndex:       c.Index(),
			Abil:             abil,
			AttackTag:        attacks.AttackTagElementalArt,
			ICDTag:           attacks.ICDTagVesnaMagicSword,
			ICDGroup:         attacks.ICDGroupVesnaMagicSword,
			StrikeType:       attacks.StrikeTypeSlash,
			Element:          attributes.Anemo,
			Durability:       25,
			Mult:             mult[c.TalentLvlSkill()],
			HitlagHaltFrames: halt * 60,
			HitlagFactor:     0.01,
		}
		c.Core.QueueAttack(ai, combat.NewCircleHitOnTarget(c.Core.Combat.PrimaryTarget(), nil, 3), frame(at), frame(at), c.particleCB)
	}
	switch c.level {
	case 1:
		strike("Windborne Sword Lv. 1", lv1, lv1Hit, 0)
	case 2:
		strike("Windborne Sword Lv. 2", lv2, lv2Hit, lv2Halt)
		c.queueBlade(lv2BladeHit, bladeLv2, 0, c.stint)
	default:
		for i, at := range lv3BladeHits {
			c.queueBlade(at, bladeLv3, i, c.stint)
		}
		c.queueBlade(lv3FinalHit, bladeLv3Final, 0, c.stint)
		if c.Base.Cons >= 6 {
			c.transposeUntil = c.Core.F + transposeWindow
		}
		c.lv3++
		if c.lv3 >= c.lv3Max {
			// The mode ends when she leaves this Lv. 3's state, on her own clock.
			token := c.modeToken
			c.QueueCharTask(func() {
				if token == c.modeToken {
					c.exitMode()
				}
			}, lv3Length)
		}
	}
}

// transpose: C6 Windborne Sword: Transpose. No Essence, cooldown or Disciplinary Action stack; one use per Lv. 3.
// The strike and the Anemo Spirit Blade carry no attack tag (they are not Skill DMG).
func (c *char) transpose() action.Info {
	c.transposeUntil = -1
	c.transposedNow = true
	star := false
	c.QueueCharTask(func() { star = c.radiance() }, frame(transposeSwitch))

	ai := info.AttackInfo{
		ActorIndex:       c.Index(),
		Abil:             "Windborne Sword: Transpose",
		AttackTag:        attacks.AttackTagNone,
		ICDTag:           attacks.ICDTagVesnaTranspose,
		ICDGroup:         attacks.ICDGroupVesnaMagicSword,
		StrikeType:       attacks.StrikeTypeSlash,
		Element:          attributes.Anemo,
		Durability:       25,
		Mult:             transposeStrikeMult,
		HitlagHaltFrames: transposeStrikeHalt * 60,
		HitlagFactor:     0.01,
	}
	c.Core.QueueAttack(ai, combat.NewCircleHitOnTarget(c.Core.Combat.PrimaryTarget(), nil, 3), frame(transposeStrike), frame(transposeStrike), c.particleCB)
	c.QueueCharTask(func() { c.landBlade(bladeTranspose, 0, star, c.stint) }, frame(transposeBlade))
	if c.inMode() {
		c.queuePinions(transposePinion, transposeLength)
	}

	length := frame(transposeLength)
	f := frames.InitAbilSlice(length)
	return action.Info{
		Frames:          frames.NewAbilFunc(f),
		AnimationLength: length,
		CanQueueAfter:   length,
		State:           action.SkillState,
	}
}

type bladeKind int

const (
	bladeLv2 bladeKind = iota
	bladeLv3
	bladeLv3Final
	bladeBurst
	bladeTranspose
)

// queueBlade: a Spirit Blade summoned now (in field stint `stint`) that lands `at` frames later. It deals Stellar Swirl
// DMG when Radiance: Stellar Swirl is active as it lands.
func (c *char) queueBlade(at float64, kind bladeKind, index, stint int) {
	land := func() { c.landBlade(kind, index, c.radiance(), stint) }
	if kind == bladeLv3 || kind == bladeLv3Final { // struck by her own animation, the others by an object of their own
		c.QueueCharTask(land, frame(at))
		return
	}
	c.Core.Tasks.Add(land, frame(at))
}

func (c *char) landBlade(kind bladeKind, index int, ssw bool, stint int) {
	ai := info.AttackInfo{
		ActorIndex: c.Index(),
		AttackTag:  attacks.AttackTagElementalArt,
		ICDTag:     attacks.ICDTagVesnaMagicSword,
		ICDGroup:   attacks.ICDGroupVesnaMagicSword,
		StrikeType: attacks.StrikeTypeSlash,
		Element:    attributes.Anemo,
		Durability: 25,
	}
	particles := true
	var anemo, star []float64
	lvl := c.TalentLvlSkill()
	switch kind {
	case bladeLv2:
		ai.Abil, anemo, star = "Windborne Sword Lv. 2 Spirit Blade", lv2Blade, lv2BladeSSw
	case bladeLv3:
		ai.Abil, anemo, star = "Windborne Sword Lv. 3 Spirit Blade", lv3Blade, lv3BladeSSw
		ai.HitlagHaltFrames, ai.HitlagFactor = lv3Halt*60, 0.01
	case bladeLv3Final:
		ai.Abil, anemo, star = "Windborne Sword Lv. 3 Spirit Blade Final Hit", lv3Final, lv3FinalSSw
		ai.HitlagHaltFrames, ai.HitlagFactor = lv3Halt*60, 0.01
	case bladeBurst:
		ai.Abil, anemo, star = "Spirit Blade", burstBlade, burstBladeSSw
		lvl = c.TalentLvlBurst()
		ai.AttackTag = attacks.AttackTagElementalBurst
		ai.ICDTag = attacks.ICDTagNone
		ai.ICDGroup = attacks.ICDGroupDefault
		ai.HitlagHaltFrames = 0.05 * 60
		ai.HitlagFactor = 0.05
		ai.IsDeployable = true // the blade is an object of its own: its hit does not stop Vesna
	case bladeTranspose:
		ai.Abil = "Windborne Sword: Transpose Spirit Blade"
		ai.AttackTag = attacks.AttackTagNone
		ai.ICDTag = attacks.ICDTagVesnaTranspose
		ai.Mult = transposeBladeMult
		ai.HitlagHaltFrames, ai.HitlagFactor = transposeBladeHalt*60, 0.01
		particles = ssw
	}
	if anemo != nil {
		ai.Mult = anemo[lvl]
		if ssw {
			ai.Mult = star[lvl]
		}
	}
	if ssw {
		ai.Abil += " (Stellar Swirl)"
		ai.AttackTag = attacks.AttackTagDirectStellarSwirl
		ai.ICDTag = attacks.ICDTagNone
		ai.ICDGroup = attacks.ICDGroupDefault
		ai.Durability = 0
		ai.IgnoreDefPercent = 1
	}
	n := c.bladeStackCount(stint)
	if c.Base.Ascension >= 1 && n > 0 {
		ai.Mult *= 1 + a1PerStack*float64(n)
	}
	var cb info.AttackCBFunc
	if particles {
		cb = c.particleCB
	}
	// The blade's snapshot reads the stacks it carries (C2 ATK).
	c.bladeStacks = n
	c.Core.QueueAttack(ai, combat.NewCircleHitOnTarget(c.Core.Combat.PrimaryTarget(), nil, 3), 0, 0, cb)
	c.bladeStacks = -1
}

func (c *char) particleCB(a info.AttackCB) {
	if a.Target.Type() != info.TargettableEnemy {
		return
	}
	if c.StatusIsActive(particleICDKey) {
		return
	}
	c.AddICD(particleICDKey, particleICD, false)
	c.Core.QueueParticle(c.Base.Key.String(), 1, attributes.Anemo, c.ParticleDelay)
}
