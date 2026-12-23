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
	// Every Charged Attack waits the 0.18s hold threshold (10.8f) before
	// ExtraAttack starts, whatever came before. The ExtraAttack clip (40f, entered
	// at 0.05) fires the first sweep at normalized 0.65 (26f) and ends into ExtraAttack1, the held state, at 38f. In the held
	// state Decoding Power rises 3.2 every 0.2s, the Condensed Beams fire 0.85s in and then every second, and each beam's +17
	// lands 1s in and then every second. A beams=N Charged Attack is released on the Nth beam's gain.
	chargeWindup         = 11
	chargeFirstTick      = 26 // first sweep, after the wind-up
	chargeHeldDelay      = 38 - chargeFirstTick
	heldTickRate         = 12
	beamFirstDelay       = 51
	beamGainFirstDelay   = 60
	overdriveFirstTick   = 38 // the weak bullet fires when the held state starts
	sweepingFireTickRate = []int{24, 18, 25, 15, 18, 24, 18, 18, 22, 18, 18, 24, 18, 18, 24, 18, 18, 24, 18, 18, 24, 18, 18, 24}
	beamTickRate         = 60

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
	c.caLength = 0
	c.currSweepingFireTick = 0
	c.caToBeams = true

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
		// validate that the number of beams requested is possible given the current decode value
		if beams > c.caMaxBeams {
			return action.Info{}, fmt.Errorf("cannot set more than %v beams", c.caMaxBeams)
		}

		decodeNeeded := maxDecode - decodeNeededForBeams[beams]/c.c1DecoderGainDiv()
		if decodeNeeded < c.decode {
			return action.Info{}, fmt.Errorf("decode too high to fire %v beams. need <%v, got %v", beams, float64(decodeNeeded)/10, float64(c.decode)/10)
		}

		c.caBeamsRemaining = beams
	}

	if c.Core.Flags.LogDebug {
		c.Core.Log.NewEvent(fmt.Sprintf("CA started with Decode (%.2f)", float64(c.decode)/10), glog.LogCharacterEvent, c.Index())
	}

	c.c1OnCAStart(windup)
	c.c2OnCAStart()
	c.c6OnCaStart()
	if c.currFagio == stateOverdriveIdle {
		c.currFagio = stateOverdriveCharge
		c.Core.Tasks.Add(func() {
			src := c.Core.F
			c.caSrc = src
			c.decodeReduceSrc = -1
			c.overdriveTicker(src)
		}, windup+overdriveFirstTick-(chargeFirstTick-firstTick))
	} else {
		// heat starts ticking from windup + first tick
		c.currFagio = stateDecoding
		c.Core.Tasks.Add(func() {
			src := c.Core.F
			c.caSrc = src
			c.decodeReduceSrc = -1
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
	src := c.Core.F
	c.decodeReduceSrc = src
	c.Core.Tasks.Add(func() { c.heatReduceTicker(src) }, 0.5*60)
}

// releaseCA ends a beams=N Charged Attack on the Nth beam's gain (10.8f hold threshold + 38f + 60f + 60f a beam from the
// press): no hit lands on that frame, so the next action may start chargeEndFrames after it.
func (c *char) releaseCA() {
	length := c.Core.F - c.caSrc - 1
	c.endCA()
	c.caLength = length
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
	c.Core.QueueAttack(ai, ap, 0, 10)

	delay := 24
	c.Core.Tasks.Add(func() { c.overdriveTicker(src) }, delay)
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
	c.c6OnBeam()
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

func (c *char) heatReduceTicker(src int) {
	// goes down by 2.5 per 0.5s, upgrade to 7.5 per 0.5s when off field
	// ignores hitlag

	if c.decodeReduceSrc != src {
		return
	}

	switch c.currFagio {
	case stateIdle:
	case stateOverdriveIdle:
	default:
		return
	}

	amt := 25
	if c.Core.Player.Active() != c.Index() {
		amt *= 3
	}
	c.reduceDecode(amt)
	if c.decode > 0 {
		c.Core.Tasks.Add(func() { c.heatReduceTicker(src) }, 0.5*60)
	}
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

func (c *char) enterOverdriveCharge() {
	// switch CA to slower ticks
	// start ticker for slower CA ticks
	if c.currFagio != stateOverdriveCharge {
		return
	}
	c.Core.Tasks.Add(func() { c.overdriveTicker(c.caSrc) }, overdriveFirstTick)
}

func (c *char) addDecode(amt int) {
	amt /= c.c1DecoderGainDiv()
	c.decode += amt

	if c.Core.Flags.LogDebug {
		c.Core.Log.NewEvent(fmt.Sprintf("Gained %.2f Decode (%.2f)", float64(amt)/10, float64(min(c.decode, maxDecode))/10), glog.LogCharacterEvent, c.Index())
	}

	if c.decode < maxDecode {
		return
	}
	c.decode = maxDecode

	reachedMaxDecode := func() {
		if c.decode < maxDecode {
			return
		}
		if c.currFagio == stateDecoding {
			c.currFagio = stateOverdriveCharge
			if c.Core.Flags.LogDebug {
				c.Core.Log.NewEvent("Enter Overdrive", glog.LogCharacterEvent, c.Index())
			}
			if c.caToBeams {
				c.exitCA()
			} else {
				c.enterOverdriveCharge()
			}
		}

		if c.currFagio == stateIdle {
			c.currFagio = stateOverdriveIdle
		}
	}
	// delay on entering overdrive state
	c.Core.Tasks.Add(reachedMaxDecode, 19)
}

func (c *char) reduceDecode(amt int) {
	if c.decode <= 0 {
		return
	}

	start := c.decode
	c.decode -= amt

	if c.decode < 500 {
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
