package anastasya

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
	"github.com/genshinsim/gcsim/pkg/reactable"
)

// Love timings (frames from the key press):
// tap E 31f with the hit at 7f; To the New World 101f to the swap with the hit at 103f; Triumph 33f to the tap E
// with the hit at 28f. Other cancels reuse these lengths.
const (
	tapFrames      = 31
	tapHitmark     = 7
	loveQFrames    = 101
	loveQHitmark   = 103
	triumphFrames  = 33
	triumphHitmark = 28

	// impact hitlag of the Crown's second stage, seconds at factor 0.01; the first and third stages have none
	crownHalt = 0.02

	// Palestar Crown: a 2s attack for 20.3s; stages at +0.4 / +0.5 / +0.7s.
	crownInterval   = 120
	crownExtra      = 18
	crownStage1     = 24
	crownStage2     = 30
	crownStage3     = 42
	crownDuration   = 20 * 60
	loveQDuration   = 20 * 60
	freezePoll      = 6
	sealInterval    = 6
	sealTimeGain    = 0.5
	sealReactGain   = 2
	sealReactICD    = 6
	sealWindow      = 120
	sealWindowCap   = 10
	sealMax         = 100
	triumphGrace    = 5 * 60
	sharingTailSecs = 8

	loveQBonusKey = "anastasya-love-q-stellar"
)

type radiance int

const (
	radianceNone radiance = iota
	radianceSSC
	radianceSSw
)

func (c *char) radiance() radiance {
	if reactable.StellarConductRadiance(c.Core) {
		return radianceSSC
	}
	if c.StatusIsActive(reactable.RadianceSwirlKey) {
		return radianceSSw
	}
	return radianceNone
}

func (c *char) ap() info.AttackPattern {
	return combat.NewCircleHitOnTarget(c.Core.Combat.PrimaryTarget(), nil, 3)
}

// cryoHit deals one Cryo hit now.
func (c *char) cryoHit(abil string, tag attacks.AttackTag, icdTag attacks.ICDTag, grp attacks.ICDGroup, dur info.Durability, mult, halt float64, cb info.AttackCBFunc) {
	ai := info.AttackInfo{
		ActorIndex: c.Index(),
		Abil:       abil,
		AttackTag:  tag,
		ICDTag:     icdTag,
		ICDGroup:   grp,
		StrikeType: attacks.StrikeTypeDefault,
		Element:    attributes.Cryo,
		Durability: dur,
		Mult:       mult,

		HitlagHaltFrames: halt * 60,
		HitlagFactor:     0.01,
		HitlagTimersOnly: true, // durations already contain her hitlag
	}
	if cb != nil {
		c.Core.QueueAttack(ai, c.ap(), 0, 0, cb)
		return
	}
	c.Core.QueueAttack(ai, c.ap(), 0, 0)
}

// stellarHit deals one Stellar Glimmer hit now in the current Radiance form. Love rows with no Radiance take the
// Stellar-Conduct form (orElseSSC); Honor rows have no Cryo form and are skipped with a warning.
func (c *char) stellarHit(abil string, ssc, ssw float64, orElseSSC bool, talentMult, halt float64) {
	ai := info.AttackInfo{
		ActorIndex:       c.Index(),
		Abil:             abil,
		ICDTag:           attacks.ICDTagNone,
		ICDGroup:         attacks.ICDGroupDefault,
		StrikeType:       attacks.StrikeTypeDefault,
		Element:          attributes.Cryo,
		Durability:       0,
		IgnoreDefPercent: 1,
		HitlagHaltFrames: halt * 60,
		HitlagFactor:     0.01,
		HitlagTimersOnly: true, // durations already contain her hitlag
	}
	switch c.radiance() {
	case radianceSSC:
		ai.Abil += " (Stellar-Conduct)"
		ai.AttackTag = attacks.AttackTagDirectStellarConduct
		ai.Mult = ssc
	case radianceSSw:
		ai.Abil += " (Stellar Swirl)"
		ai.AttackTag = attacks.AttackTagDirectStellarSwirl
		ai.Mult = ssw
	default:
		if !orElseSSC {
			c.Core.Log.NewEvent(abil+" skipped: Honor Stellar hits have no Cryo form without Radiance", glog.LogWarnings, c.Index())
			return
		}
		ai.Abil += " (Stellar-Conduct)"
		ai.AttackTag = attacks.AttackTagDirectStellarConduct
		ai.Mult = ssc
	}
	ai.Mult *= talentMult
	c.Core.QueueAttack(ai, c.ap(), 0, 0)
}

func (c *char) loveInit() {
	// To the New World: party Stellar Glimmer reaction DMG bonus for its full duration from the hit.
	bonus := burstStellarBonus[c.TalentLvlBurst()]
	for _, char := range c.Core.Player.Chars() {
		char.AddReactBonusMod(character.ReactBonusMod{
			Base: modifier.NewBase(loveQBonusKey, -1),
			Amount: func(ai info.AttackInfo) float64 {
				if c.Core.F >= c.qBonusEnd || !ai.AttackTag.IsStellar() {
					return 0
				}
				return bonus
			},
		})
	}
	// Sealing: every Stellar Glimmer hit adds 2 (0.1s ICD, at most 10 per 2s window) while the handler lasts.
	c.Core.Events.Subscribe(event.OnEnemyDamage, func(args ...any) {
		atk, ok := args[1].(*info.AttackEvent)
		if !ok || !atk.Info.AttackTag.IsStellar() {
			return
		}
		if !c.sealStarted || c.Core.F >= c.qEnd || c.Core.F < c.sealReactionReady || c.windowGain+sealReactGain > sealWindowCap {
			return
		}
		c.sealReactionReady = c.Core.F + sealReactICD
		c.windowGain += sealReactGain
		c.sealValue = min(sealMax, c.sealValue+sealReactGain)
		c.unlockIfReady()
	}, "anastasya-seal-stellar")
}

var tapFramesSlice = frames.InitAbilSlice(tapFrames)

// tapSkill: Love tap E. Palestar Crown starts at the hit; Accolades (and C2/C6 Love windows) at the press.
func (c *char) tapSkill() (action.Info, error) {
	c.SetCD(action.ActionSkill, 15*60)
	c.accoladesEnd = c.Core.F + 20*60
	c.c2End = c.Core.F + 30*60
	c.c2HonorEnd = never
	c.c6LoveTrigger()

	c.Core.Tasks.Add(func() {
		c.cryoHit("Tap Skill", attacks.AttackTagElementalArt, attacks.ICDTagNone, attacks.ICDGroupDefault, 25, skillTap[c.TalentLvlSkill()], 0, c.particleCB)
		c.crownEnd = c.Core.F + crownDuration + crownExtra
		c.crownSrc++
		src := c.crownSrc
		c.Core.Tasks.Add(func() { c.crownTick(src) }, crownInterval)
	}, tapHitmark)

	return action.Info{
		Frames:          frames.NewAbilFunc(tapFramesSlice),
		AnimationLength: tapFrames,
		CanQueueAfter:   tapFrames,
		State:           action.SkillState,
	}, nil
}

func (c *char) crownTick(src int) {
	if src != c.crownSrc || c.Core.F >= c.crownEnd {
		return
	}
	lvl := c.TalentLvlSkill()
	// every stage lands behind the hits that were already planned for its frame
	last := func(delay int, stage func()) {
		c.Core.Tasks.Add(func() { c.Core.Tasks.Add(stage, 0) }, delay)
	}
	last(crownStage1, func() {
		c.cryoHit("Palestar Crown", attacks.AttackTagElementalArt, attacks.ICDTagAnastasyaCrown, attacks.ICDGroupAnastasyaCrown, 25, crownCryo[lvl], 0, nil)
	})
	last(crownStage2, func() {
		if c.radiance() != radianceNone {
			c.stellarHit("Palestar Crown", crownSSC[lvl], crownSSw[lvl], true, 1, crownHalt)
		} else {
			c.cryoHit("Palestar Crown", attacks.AttackTagElementalArt, attacks.ICDTagAnastasyaCrown, attacks.ICDGroupAnastasyaCrown, 25, crownCryo[lvl], crownHalt, nil)
		}
		// the third stage exists only while To the New World's handler does
		if c.Core.F < c.qEnd {
			last(crownStage3-crownStage2, func() {
				c.stellarHit("Palestar Crown Additional", crownExtraSSC[c.TalentLvlBurst()], crownExtraSSw[c.TalentLvlBurst()], true, 1, 0)
			})
		}
	})
	c.Core.Tasks.Add(func() { c.crownTick(src) }, crownInterval)
}

var loveQFramesSlice = frames.InitAbilSlice(loveQFrames)

// loveBurst: To the New World. The handler (and the Crown freeze) start at the press, the hit and the party
// Stellar bonus at the hit; Sealing starts when Anastasya leaves the field.
func (c *char) loveBurst() (action.Info, error) {
	c.SetCD(action.ActionBurst, 18*60)
	c.ConsumeEnergy(6)

	c.qSrc++
	src := c.qSrc
	c.sealStarted, c.sealed, c.sealValue = false, false, 0
	c.sharingEnd, c.graceEnd = never, never
	c.qEnd = c.Core.F + loveQHitmark + loveQDuration

	var freeze func()
	freeze = func() {
		if src != c.qSrc || c.Core.F >= c.qEnd {
			return
		}
		if c.Core.F < c.crownEnd {
			c.crownEnd = min(c.Core.F+99*60, c.crownEnd+freezePoll)
		}
		c.Core.Tasks.Add(freeze, freezePoll)
	}
	c.Core.Tasks.Add(freeze, freezePoll)

	c.Core.Tasks.Add(func() {
		if src == c.qSrc {
			c.qBonusEnd = c.Core.F + loveQDuration
		}
		c.cryoHit("To the New World", attacks.AttackTagElementalBurst, attacks.ICDTagNone, attacks.ICDGroupDefault, 25, burstLove[c.TalentLvlBurst()], 0, nil)
	}, loveQHitmark)
	c.Core.Tasks.Add(func() {
		if src == c.qSrc {
			c.stopBurst()
		}
	}, loveQHitmark+loveQDuration)

	return action.Info{
		Frames:          frames.NewAbilFunc(loveQFramesSlice),
		AnimationLength: loveQFrames,
		CanQueueAfter:   loveQFrames,
		State:           action.BurstState,
	}, nil
}

func (c *char) startSeal() {
	if c.sealStarted || c.Core.F >= c.qEnd {
		return
	}
	c.sealStarted, c.sealed = true, true
	c.sharingEnd = always
	c.sealValue, c.windowGain = 0, 0
	c.sealReactionReady = never
	src := c.qSrc
	var grow, reset func()
	grow = func() {
		if src != c.qSrc || c.Core.F >= c.qEnd {
			return
		}
		c.sealValue = min(sealMax, c.sealValue+sealTimeGain)
		c.unlockIfReady()
		c.Core.Tasks.Add(grow, sealInterval)
	}
	reset = func() {
		if src != c.qSrc || c.Core.F >= c.qEnd {
			return
		}
		c.windowGain = 0
		c.Core.Tasks.Add(reset, sealWindow)
	}
	c.Core.Tasks.Add(grow, sealInterval)
	c.Core.Tasks.Add(reset, sealWindow)
}

func (c *char) unlockIfReady() {
	if !c.sealed || c.sealValue < sealMax {
		return
	}
	c.sealed = false
	c.sealValue = sealMax
	c.sharingEnd = c.Core.F + sharingTailSecs*60
	c.Core.Log.NewEvent("anastasya unsealed", glog.LogCharacterEvent, c.Index())
}

// stopBurst ends To the New World's handler (its duration or Triumph). Accolades stay shared until 8s after the seal was full, or
// 8s after this if it never was, and a full seal leaves a 5s Triumph grace.
func (c *char) stopBurst() {
	live := c.qEnd != never
	c.qEnd = never
	if c.sealStarted && live {
		c.sealed = false
		if c.sharingEnd == always {
			c.sharingEnd = c.Core.F + sharingTailSecs*60
		}
		if c.sealValue >= sealMax {
			c.graceEnd = c.Core.F + triumphGrace
		}
	}
}

func (c *char) triumphReady() bool {
	return c.swappedIn && c.sealValue >= sealMax && (c.Core.F < c.qEnd || c.Core.F < c.graceEnd)
}

var triumphFramesSlice = frames.InitAbilSlice(triumphFrames)

// triumph: the swap-in's automatic action once the seal reached 100 (written as skill).
func (c *char) triumph() (action.Info, error) {
	c.stopBurst()
	c.qSrc++
	c.sealValue = 0
	c.sealStarted = false
	c.graceEnd = never
	c.Core.Tasks.Add(func() {
		c.stellarHit("Triumph", triumphSSC[c.TalentLvlBurst()], triumphSSw[c.TalentLvlBurst()], true, 1, 0)
	}, triumphHitmark)
	return action.Info{
		Frames:          frames.NewAbilFunc(triumphFramesSlice),
		AnimationLength: triumphFrames,
		CanQueueAfter:   triumphFrames,
		State:           action.SkillState,
	}, nil
}

// endLove: a Hold E removes the Crown, To the New World's handler and its Stellar bonus.
func (c *char) endLove() {
	c.crownEnd = never
	c.crownSrc++
	if c.qEnd != never {
		c.stopBurst()
		c.qSrc++
	}
	c.qBonusEnd = never
}
