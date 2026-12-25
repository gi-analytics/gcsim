package sandrone

import (
	"errors"
	"fmt"
	"math"

	"github.com/genshinsim/gcsim/internal/frames"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/glog"
	"github.com/genshinsim/gcsim/pkg/core/info"
)

var (
	chargeEndFrames []int
	// The Charged Attack starts 25f after the press, fires its first sweep 26f later and is in the held state from 38f on. In the held
	// state Decoding Power rises 3.2 every 0.2s, the Condensed Beams fire 0.85s in and then every second, and each beam's +17
	// lands 1s in and then every second. A beams=N Charged Attack is released on the Nth beam's gain.
	chargeWindup         = 25
	chargeFirstTick      = 26 // first sweep, after the wind-up
	chargeHeldDelay      = 38 - chargeFirstTick
	heldTickRate         = 12
	beamFirstDelay       = 51
	beamGainFirstDelay   = 60
	overdriveFirstTick   = 38 // the first shot fires with the held state
	overdriveTravel      = 3  // travel of the first shot
	forceSetDelay        = 15 // 0.25s after the third beam's gain (sixth from C1) Decoding Power becomes 100
	sweepingFireTickRate = []int{24, 18, 25, 15, 18, 24, 18, 18, 22, 18, 18, 24, 18, 18, 24, 18, 18, 24, 18, 18, 24, 18, 18, 24}
	beamTickRate         = 60
	decayInterval        = 30
	decayAmount          = 25

	decodeNeededForBeams = []int{0, 128, 458, 788, 1118, 1448, 1778}
)

func init() {
	chargeEndFrames = frames.InitAbilSlice(20) // CA -> N1/CA
	// ExtraAttack3 (192f): N1 / E / Q / CA open at 0f, Run at normalized 0.08 (15.4f)
	chargeEndFrames[action.ActionAttack] = 0
	chargeEndFrames[action.ActionCharge] = 0
	chargeEndFrames[action.ActionSkill] = 0
	chargeEndFrames[action.ActionBurst] = 0
	chargeEndFrames[action.ActionDash] = 0
	chargeEndFrames[action.ActionJump] = 0
	chargeEndFrames[action.ActionWalk] = 15
	chargeEndFrames[action.ActionSwap] = 1
}

// Charged Attack
// Summons the Facilitatrice Automatisee Generaliste Interactive et Omnitache, or "Fagio," and
// switches it to Decoding mode: Unleashes a sweeping fire attack on enemies in front, as well as
// periodically fires condensed beams, dealing AoE Cryo DMG.
//
// Radiance: Stellar Glimmer: The condensed beams will instead deal AoE Cryo DMG that is considered
// the corresponding Stellar Glimmer reaction DMG.
//
// While in Decoding mode, Fagio's Decoding Power will continuously increase. Firing condensed beams
// will also further increase its Decoding Power.
//
// When Fagio's Decoding Power reaches the maximum of 100 points, it switches to Power Overdrive
// mode, in which it fires at opponents with longer intervals, dealing Cryo DMG. It will be unable
// to switch to Decoding mode at this time.
//
// When not in Decoding mode, Fagio's Decoding Power gradually decreases. When Sandrone is
// off-field, she will focus on maintaining Fagio, causing its Decoding Power to decrease at 300%
// the original rate.
//
// Fagio exits Power Overdrive mode when its Decoding Power has decreased to under 50.
func (c *char) ChargeAttack(p map[string]int) (action.Info, error) {
	windup, firstTick := chargeWindup, chargeFirstTick
	if p["n0"] == 1 {
		// E N0 CA: the attack pressed in the E flow is buffered until 0.38 of the 66f ElementalArt_BS clip (25.08f), then
		// MarionetteEArtBSInput thinks once after 0.15s (9f) and ExtraAttack is entered at 0.19 instead of 0.05: the first
		// sweep and the held state come 5.6f sooner (20f / 32f).
		windup = max(0, c.skillSrc+25-c.Core.F) + 9
		firstTick = chargeFirstTick - 6
	}
	c.lateDecay()
	c.caLength = 0
	c.currSweepingFireTick = 0
	c.caToBeams = true
	c.beamGains = 0

	beams, okBeams := p["beams"]
	if !okBeams {
		beams = c.caMaxBeams
	}

	frames, okFrames := p["frames"]

	if okBeams && okFrames {
		return action.Info{}, fmt.Errorf("cannot use both 'beams' and 'frames'")
	}

	// hold=N: the button is let go N frames after the press, behind everything that happens on that frame (its Decoding Power tick still counts)
	hold, okHold := p["hold"]
	if okHold && (okBeams || okFrames) {
		return action.Info{}, errors.New("cannot use 'hold' together with 'beams' or 'frames'")
	}
	if okHold && hold < windup+firstTick {
		return action.Info{}, fmt.Errorf("hold must be at least %v frames", windup+firstTick)
	}

	if okHold {
		c.caToBeams = false
		c.caLength = hold - windup - firstTick
		c.caBeamsRemaining = math.MaxInt
		c.Core.Tasks.Add(func() { c.Core.Tasks.Add(c.releaseCA, 0) }, hold)
	} else if okFrames {
		c.caToBeams = false
		c.caLength = frames
		c.caBeamsRemaining = math.MaxInt
		c.Core.Tasks.Add(c.exitCA, windup+firstTick+c.caLength)
	} else {
		// validate that the number of beams requested is possible given the decode value ExtraAttack will start with
		if beams > c.caMaxBeams {
			return action.Info{}, fmt.Errorf("cannot set more than %v beams", c.caMaxBeams)
		}

		decodeNeeded := maxDecode - decodeNeededForBeams[beams]/c.c1DecoderGainDiv()
		if start := c.decodeAt(windup); decodeNeeded < start {
			return action.Info{}, fmt.Errorf("decode too high to fire %v beams. need <%v, got %v", beams, float64(decodeNeeded)/10, float64(start)/10)
		}

		c.caBeamsRemaining = beams
	}

	if c.Core.Flags.LogDebug {
		c.Core.Log.NewEvent(fmt.Sprintf("CA started with Decode (%.2f)", float64(c.decode)/10), glog.LogCharacterEvent, c.Index())
	}

	c.decayStop = c.Core.F + windup // Decoding Power decays until ExtraAttack starts
	c.c1OnCAStart(windup)
	c.c2OnCAStart()
	c.c6OnCaStart()
	if c.currFagio == stateOverdriveIdle {
		c.currFagio = stateOverdriveCharge
		c.Core.Tasks.Add(func() {
			src := c.Core.F
			c.caSrc = src
			c.overdriveTicker(src)
		}, windup+overdriveFirstTick-(chargeFirstTick-firstTick))
	} else {
		// heat starts ticking from windup + first tick
		c.currFagio = stateDecoding
		c.Core.Tasks.Add(func() {
			src := c.Core.F
			c.caSrc = src
			if c.caToBeams {
				c.caLength = chargeHeldDelay + heldTickRate
			}
			c.sweepingFireTicker(src)
			c.Core.Tasks.Add(func() { c.gainHeatTicker(src) }, chargeHeldDelay+heldTickRate)
			c.Core.Tasks.Add(func() { c.beamTicker(src) }, chargeHeldDelay+beamFirstDelay)
			c.Core.Tasks.Add(func() { c.beamGainTicker(src) }, chargeHeldDelay+beamGainFirstDelay)
		}, windup+firstTick)
	}

	return action.Info{
		Frames: func(next action.Action) int {
			return windup + firstTick + c.caLength + chargeEndFrames[next] + 1
		},
		AnimationLength: math.MaxInt, // there is no upper limit on the duration of the CA
		CanQueueAfter:   windup + firstTick + chargeEndFrames[action.ActionDash],
		State:           action.ChargeAttackState,
	}, nil
}

func (c *char) exitCA() {
	// exit the CA next frame so we aren't starting another action the same frame as the hitmark
	c.Core.Tasks.Add(c.endCA, 1)
}

func (c *char) endCA() {
	switch c.currFagio {
	case stateDecoding:
		c.currFagio = stateIdle
	case stateOverdriveCharge:
		c.currFagio = stateOverdriveIdle
	}
	// setting the length to 0 immediately stops the CA
	c.caLength = 0
	c.caSrc = -1
	c.c1OnRelease()
	c.lateDecay()
}

// releaseCA ends a beams=N Charged Attack on the Nth beam's gain (10.8f hold threshold + 38f + 60f + 60f a beam from the
// press): no hit lands on that frame, so the next action may start chargeEndFrames after it.
func (c *char) releaseCA() {
	length := c.Core.F - c.caSrc - 1
	c.endCA()
	c.caLength = length
	c.releasedAt = c.Core.F
}

func (c *char) sweepingFireTicker(src int) {
	if c.caSrc != src {
		return
	}

	if c.currFagio != stateDecoding {
		return
	}

	if c.caLength+c.caSrc < c.Core.F {
		return
	}

	ai := info.AttackInfo{
		ActorIndex: c.Index(),
		Abil:       "Sweeping Fire",
		AttackTag:  attacks.AttackTagExtra,
		ICDTag:     attacks.ICDTagSandroneExtraAttackSweepingFire,
		ICDGroup:   attacks.ICDGroupSandroneSweepingFire,
		StrikeType: attacks.StrikeTypeDefault,
		Element:    attributes.Cryo,
		Durability: 25,
		Mult:       chargeSweep[c.TalentLvlAttack()],
	}

	// approximate the gadget hitbox as a long rectangle
	ap := combat.NewBoxHitOnTarget(
		c.Core.Combat.Player(),
		info.Point{Y: -7.5},
		3,
		15,
	)

	c.Core.QueueAttackLast(ai, ap)

	delay := sweepingFireTickRate[c.currSweepingFireTick]
	c.currSweepingFireTick += 1
	c.currSweepingFireTick %= len(sweepingFireTickRate)
	c.Core.Tasks.Add(func() { c.sweepingFireTicker(src) }, delay)
}

func (c *char) overdriveTicker(src int) {
	if c.caSrc != src {
		return
	}

	if c.currFagio != stateOverdriveCharge {
		return
	}

	if c.caLength+c.caSrc < c.Core.F {
		return
	}

	c.overdriveShot()
	c.Core.Tasks.Add(func() { c.overdriveTicker(src) }, 24)
}

func (c *char) overdriveShot() {
	ai := info.AttackInfo{
		ActorIndex: c.Index(),
		Abil:       "Power Overdrive",
		AttackTag:  attacks.AttackTagExtra,
		ICDTag:     attacks.ICDTagSandroneExtraAttackSweepingFire,
		ICDGroup:   attacks.ICDGroupSandroneSweepingFire,
		StrikeType: attacks.StrikeTypeDefault,
		Element:    attributes.Cryo,
		Durability: 25,
		Mult:       chargeOverdrive[c.TalentLvlAttack()],
	}

	// approximate the gadget hitbox as a long rectangle
	ap := combat.NewBoxHitOnTarget(
		c.Core.Combat.Player(),
		info.Point{Y: -7.5},
		3,
		15,
	)
	c.Core.QueueAttack(ai, ap, 0, overdriveTravel)
}

func (c *char) beamTicker(src int) {
	if c.caSrc != src {
		return
	}

	if c.currFagio != stateDecoding {
		return
	}

	if c.caLength+c.caSrc < c.Core.F {
		return
	}

	ai := info.AttackInfo{
		ActorIndex:     c.Index(),
		Abil:           "Condensed Beam",
		AttackTag:      attacks.AttackTagExtra,
		AdditionalTags: []attacks.AttackTag{attacks.AttackTagSandroneBeam},
		ICDTag:         attacks.ICDTagSandroneExtraAttackLaser,
		ICDGroup:       attacks.ICDGroupDefault,
		StrikeType:     attacks.StrikeTypeBlunt,
		PoiseDMG:       45,
		Element:        attributes.Cryo,
		Durability:     25,
		Mult:           chargeBeam[c.TalentLvlAttack()],
	}
	c.toStellar(&ai, chargeBeamSSC[c.TalentLvlAttack()], chargeBeamSSw[c.TalentLvlAttack()])

	// approximate the gadget hitbox as a long rectangle
	ap := combat.NewBoxHitOnTarget(
		c.Core.Combat.Player(),
		info.Point{Y: -7.5},
		3,
		15,
	)

	c.c2OnBeam()
	c.Core.QueueAttackLast(ai, ap, c.particleCB)

	c.Core.Tasks.Add(func() { c.beamTicker(src) }, beamTickRate)
}

// Avatar_Marionette_TriggerBullet think: +17 Decoding Power 1s into the held state and every second after, 9f after
// each beam. A beams=N Charged Attack is released on the Nth gain.
func (c *char) beamGainTicker(src int) {
	if c.caSrc != src {
		return
	}

	if c.currFagio != stateDecoding {
		return
	}

	if c.caLength+c.caSrc < c.Core.F {
		return
	}

	c.beamGains++
	c.c6OnBeamGain()
	if c.beamGains == c.forceBeams() {
		at := c.Core.F
		c.forceSrc = at
		c.Core.Tasks.Add(func() {
			if c.forceSrc == at {
				c.fillDecode()
			}
		}, forceSetDelay)
	}
	c.addDecode(170)

	if c.currFagio != stateDecoding {
		return
	}

	c.caBeamsRemaining -= 1
	if c.caBeamsRemaining <= 0 {
		c.releaseCA()
		return
	}

	c.Core.Tasks.Add(func() { c.beamGainTicker(src) }, beamTickRate)
}

// decayTicker: the client's Decoding Power driver thinks every 0.5s from the start of the fight and takes 2.5 points, 7.5 while she is off
// the field. It keeps its own clock: neither a release nor the Skill restarts it. It is held back from ExtraAttack to the release of a
// Charged Attack and while the Skill's own 0.1s ticks run. Ignores hitlag.
func (c *char) decayTicker() {
	c.Core.Tasks.Add(c.decayTicker, decayInterval)
	if c.decayBlocked() {
		c.decayMissed = c.Core.F
		return
	}
	c.decayStep()
}

func (c *char) decayBlocked() bool {
	if c.currFagio == stateDecoding || c.currFagio == stateOverdriveCharge {
		return c.Core.F >= c.decayStop
	}
	return c.Core.Player.Active() == c.Index() && c.Core.Player.CurrentState() == action.SkillState
}

// lateDecay: the step of the frame on which the Charged Attack or the Skill ends counts.
func (c *char) lateDecay() {
	if c.decayMissed == c.Core.F {
		c.decayMissed = -1
		c.decayStep()
	}
}

func (c *char) decayStep() {
	amt := decayAmount
	if c.Core.Player.Active() != c.Index() {
		amt *= 3
	}
	c.reduceDecode(amt)
}

// decodeAt: Decoding Power left when ExtraAttack starts, `windup` frames from now, with the decay steps still to come.
func (c *char) decodeAt(windup int) int {
	steps := (c.Core.F+windup-1)/decayInterval - c.Core.F/decayInterval
	return max(0, c.decode-steps*decayAmount)
}

func (c *char) gainHeatTicker(src int) {
	// goes up by 3.2 per 0.2s
	// ignores hitlag
	// big beam adds 17 heat

	if c.caSrc != src {
		return
	}

	if c.currFagio != stateDecoding {
		return
	}

	c.addDecode(32)

	if c.currFagio != stateDecoding {
		return
	}

	delay := heldTickRate

	if c.caToBeams {
		c.caLength = c.Core.F - c.caSrc + delay
	}

	c.Core.Tasks.Add(func() { c.gainHeatTicker(src) }, delay)
}

// enterOverdrive: Power Overdrive starts at once. The hold ticks, beams and sweeps stop and the first of its own shots leaves with the
// change. A Charged Attack held for a number of beams is let go here.
func (c *char) enterOverdrive() {
	switch c.currFagio {
	case stateDecoding:
		c.currFagio = stateOverdriveCharge
		if c.Core.Flags.LogDebug {
			c.Core.Log.NewEvent("Enter Overdrive", glog.LogCharacterEvent, c.Index())
		}
		if c.caToBeams {
			c.overdriveShot()
			c.releaseCA()
			return
		}
		c.overdriveTicker(c.caSrc)
	case stateIdle:
		c.currFagio = stateOverdriveIdle
		if c.releasedAt == c.Core.F { // still in the held state on the frame she lets go
			c.overdriveShot()
		}
	}
}

// forceBeams: the beam whose gain is followed by the set to 100 (none at C6, where the third beam becomes the Condensed Cluster Beam).
func (c *char) forceBeams() int {
	switch {
	case c.Base.Cons >= 6:
		return -1
	case c.Base.Cons >= 1:
		return 6
	}
	return 3
}

// fillDecode: the set to 100, 0.25s after that beam's gain or at once when the Skill starts first.
func (c *char) fillDecode() {
	c.forceSrc = -1
	c.addDecode(maxDecode * c.c1DecoderGainDiv())
}

func (c *char) addDecode(amt int) {
	amt /= c.c1DecoderGainDiv()
	c.decode = min(c.decode+amt, maxDecode)

	if c.Core.Flags.LogDebug {
		c.Core.Log.NewEvent(fmt.Sprintf("Gained %.2f Decode (%.2f)", float64(amt)/10, float64(c.decode)/10), glog.LogCharacterEvent, c.Index())
	}

	if c.decode >= overdriveDecode {
		c.enterOverdrive()
	}
}

func (c *char) reduceDecode(amt int) {
	if c.decode <= 0 {
		return
	}

	start := c.decode
	c.decode -= amt

	// Overdrive ends at 50 or less. A Charged Attack that is winding up keeps its state.
	if c.decode <= 500 && c.currFagio != stateDecoding {
		c.currFagio = stateIdle
	}

	if c.decode < 0 {
		c.decode = 0
	}

	if c.Core.Flags.LogDebug {
		c.Core.Log.NewEvent(fmt.Sprintf("Reduced %.2f Decode (%.2f)", float64(amt)/10, float64(c.decode)/10), glog.LogCharacterEvent, c.Index())
	}

	actualAmt := start - c.decode
	c.a1OnDecreaseDecode(actualAmt)
}
