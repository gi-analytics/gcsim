package mitya

import (
	"slices"

	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/glog"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/reactable"
)

// Core and Beacon timers, in frames.
const (
	coreDuration      = 25 * 60 // Detection Core Duration (talent text)
	coreInterval      = 90      // Steady Core attack every 1.5s
	changeWindow      = 6 * 60  // a Skill tap within 6s of the cast switches the Core state
	changeCooldown    = 90      // 1.5s between the cast / switches
	beaconTickFrames  = 6       // charge timer step 0.1s
	beaconProgressReq = 15      // a Beacon each 1.5s of charge (progress > 1.49, costs 1.5)
	beaconWindow      = 30      // 3s of charge per Stellar-Conduct (Stellar Jubilee)
	overloadedWindow  = 60      // 6s with his own Overloaded Core (A1)
	reactionThrottle  = 6       // 0.1s between counted reactions
	overflowDelay     = 27      // 0.45s: Steady Core consumes a Beacon created at the cap
	beaconLifetime    = 6 * 60
	beaconLifetimeA4  = 10 * 60
	beaconCap         = 4
	beaconCapC1       = 5
	critDuration      = 15 * 60
	critStackCap      = 4
	burstBeaconGap    = 9 // 0.15s between the Burst's 3 Beacons
	burstExtraBeacons = 2
	prolongBelow      = 119 // a timer with at most 1.999s left ...
	prolongAdd        = 60  // ... gains 1s when a Gradient Detonation check runs
)

const (
	partnerHitRadius = 5
	coreAbil         = "Steady State Core"
	overflowAbil     = "Steady State Core Gradient Beacon Consumption"
	detonateAbil     = "Steady State Core Detonation"
	c1EnergyICDKey   = "mitya-c1-energy-icd"
)

// holdBeacons sets the shared Beacon lifetime; the Polestar Field lives as long as it.
func (c *char) holdBeacons(end int) {
	c.beaconEnd = end
	c.beaconSrc++
	src := c.beaconSrc
	reactable.HoldPolestarField(c.Core, end-c.Core.F)
	c.Core.Tasks.Add(func() {
		if src != c.beaconSrc {
			return
		}
		c.beacons = 0
		reactable.EndPolestarField(c.Core)
		c.Core.Log.NewEvent("mitya beacons expired", glog.LogCharacterEvent, c.Index())
	}, end-c.Core.F)
}

func (c *char) holdCore(end int) {
	c.coreEnd = end
	c.coreSrc++
	src := c.coreSrc
	c.Core.Tasks.Add(func() {
		if src != c.coreSrc {
			return
		}
		c.endCore()
	}, end-c.Core.F)
}

// prolong: each Gradient Detonation check adds 1s to the Beacon and Core lifetimes that have at most 1.999s left.
func (c *char) prolong() {
	f := c.Core.F
	if f < c.beaconEnd && c.beaconEnd-f <= prolongBelow {
		c.holdBeacons(c.beaconEnd + prolongAdd)
	}
	if f < c.coreEnd && c.coreEnd-f <= prolongBelow {
		c.holdCore(c.coreEnd + prolongAdd)
	}
}

func (c *char) createBeacon() {
	n := c.count()
	c.holdBeacons(c.Core.F + c.lifetime)
	if n >= c.beaconCap() && c.coreUp() && c.steady {
		// Steady State Core consumes a Beacon created at the cap.
		c.partnerSSC(overflowAbil, coreConsume[c.TalentLvlSkill()], overflowDelay, 0)
		c.consume(1)
		c.c6Consume(false, n)
	} else {
		c.beacons = min(c.beaconCap(), n+1)
	}
	c.Core.Log.NewEvent("mitya beacon created", glog.LogCharacterEvent, c.Index()).
		Write("beacons", c.count()).Write("expiry", c.beaconEnd)
	c.c1Energy()
	if c.Base.Ascension >= 4 {
		if c.Core.F >= c.critUntil {
			c.critStacks = 0
		}
		c.critStacks = min(critStackCap, c.critStacks+1)
		c.critUntil = c.Core.F + critDuration
	}
}

func (c *char) consume(n int) {
	c.consumed += n
	c.c4()
}

// beaconChargeInit: every Stellar-Conduct (any party member) charges the Beacon timer: 1 Beacon per 1.5s of charge,
// 3s of charge (6s with his own Overloaded Core, A1). A new reaction refreshes the charge without restarting the steps.
func (c *char) beaconChargeInit() {
	c.Core.Events.Subscribe(event.OnStellarConduct, func(args ...any) {
		if c.Core.F < c.reactionReady {
			return
		}
		c.reactionReady = c.Core.F + reactionThrottle
		window := beaconWindow
		if !c.steady && c.coreUp() && c.Base.Ascension >= 1 {
			window = overloadedWindow
		}
		c.stepsLeft = window
		if !c.charging {
			c.charging = true
			c.nextTick = c.Core.F + beaconTickFrames
			c.Core.Tasks.Add(c.chargeTick, beaconTickFrames)
		}
	}, "mitya-beacon-charge")
}

// strikeAt lands a hit after `delay` frames, see onFrame.
func (c *char) strikeAt(ai info.AttackInfo, ap info.AttackPattern, delay int) {
	c.onFrame(func() { c.Core.QueueAttack(ai, ap, 0, 0) }, delay)
}

// onFrame runs a hit of his after `delay` frames. It is planned one frame ahead: behind a Beacon timer step of the same frame
// (the step counts first, then the hit's reaction refills the timer), and before the hits summons make on that frame
// (QueueAttackLast).
func (c *char) onFrame(hit func(), delay int) {
	c.Core.Tasks.Add(func() { c.Core.Tasks.Add(hit, 1) }, delay-1)
}

func (c *char) chargeTick() {
	c.progress++
	c.stepsLeft--
	if c.progress >= beaconProgressReq {
		c.progress -= beaconProgressReq
		c.createBeacon()
	}
	if c.stepsLeft >= 1 {
		c.nextTick = c.Core.F + beaconTickFrames
		c.Core.Tasks.Add(c.chargeTick, beaconTickFrames)
		return
	}
	c.charging = false
}

// pendingCreations: frames after now at which the last Burst and the running charge timer create Beacons up to `until`
// frames, if no new reaction refreshes the timer.
func (c *char) pendingCreations(until int) []float64 {
	var out []float64
	for _, f := range c.burstMade {
		if f > c.Core.F && f <= c.Core.F+until {
			out = append(out, float64(f-c.Core.F))
		}
	}
	if !c.charging {
		return out
	}
	p, s, t := c.progress, c.stepsLeft, c.nextTick
	for t <= c.Core.F+until {
		p++
		s--
		if p >= beaconProgressReq {
			p -= beaconProgressReq
			out = append(out, float64(t-c.Core.F))
		}
		if s < 1 {
			break
		}
		t += beaconTickFrames
	}
	slices.Sort(out)
	return out
}

func (c *char) castCore(hold bool) {
	if c.coreUp() {
		c.endCore()
	}
	c.steady = !hold
	c.changeWindowEnd = c.Core.F + changeWindow
	c.lastSwitch = c.Core.F
	c.tickSrc++
	if c.steady {
		c.startTicks()
	}
	c.holdCore(c.Core.F + coreDuration)
	c.Core.Log.NewEvent("mitya detection core created", glog.LogCharacterEvent, c.Index()).Write("steady", c.steady)
	if c.Base.Cons >= 1 {
		c.createBeacon()
	}
}

// switchCore: Steady to Overloaded keeps every Beacon (no detonation); Overloaded to
// Steady restarts the 1.5s Core attacks. The Core keeps its remaining duration.
func (c *char) switchCore() {
	c.lastSwitch = c.Core.F
	if c.steady {
		c.steady = false
		c.tickSrc++
	} else {
		c.steady = true
		c.startTicks()
	}
	c.Core.Log.NewEvent("mitya core switched", glog.LogCharacterEvent, c.Index()).Write("steady", c.steady)
}

// endCore: a Steady Core consumes every Beacon when it ends or a new Core is cast.
// The detonation is snapshotted after the Beacons are gone and the Core has ended (no A1 / C1 / C2 Core buffs on it),
// the hit's stats are read after detonate() and endCore() have run.
func (c *char) endCore() {
	n := 0
	if c.steady {
		n = c.count()
	}
	if n > 0 {
		c.beacons = 0
		for range n {
			c.c6Consume(false, 0)
		}
	}
	c.coreEnd = 0
	c.coreSrc++
	c.changeWindowEnd = 0
	c.tickSrc++
	if n > 0 {
		// On a recast the old Core's detonation lands behind the Skill hit of the same frame.
		mult := coreDetonate[c.TalentLvlSkill()] * float64(n)
		c.Core.Tasks.Add(func() { c.partnerSSC(detonateAbil, mult, 0, 0.05) }, 0)
		c.consume(n)
	}
}

func (c *char) startTicks() {
	c.tickSrc++
	src := c.tickSrc
	var tick func()
	tick = func() {
		if src != c.tickSrc || !c.coreUp() || !c.steady {
			return
		}
		ai := info.AttackInfo{
			ActorIndex:       c.Index(),
			Abil:             coreAbil,
			AttackTag:        attacks.AttackTagElementalArt,
			ICDTag:           attacks.ICDTagMityaPartner,
			ICDGroup:         attacks.ICDGroupDefault,
			StrikeType:       attacks.StrikeTypeDefault,
			Element:          attributes.Electro,
			Durability:       25,
			Mult:             coreDmg[c.TalentLvlSkill()] * c.c6CoreMult(),
			HitlagHaltFrames: 0.02 * 60,
			HitlagFactor:     0.01,
			IsDeployable:     true,
		}
		c.Core.QueueAttackLast(ai, combat.NewCircleHitOnTarget(c.Core.Combat.PrimaryTarget(), nil, partnerHitRadius))
		c.Core.Tasks.Add(tick, coreInterval)
	}
	c.Core.Tasks.Add(tick, coreInterval)
}

// partnerSSC: a Detection Core hit that is Stellar-Conduct reaction DMG on his Elemental Mastery.
func (c *char) partnerSSC(abil string, mult float64, delay int, halt float64) {
	ai := info.AttackInfo{
		ActorIndex:       c.Index(),
		Abil:             abil + stellarConductText,
		AttackTag:        attacks.AttackTagDirectStellarConduct,
		ICDTag:           attacks.ICDTagNone,
		ICDGroup:         attacks.ICDGroupDefault,
		StrikeType:       attacks.StrikeTypeDefault,
		Element:          attributes.Electro,
		Durability:       0,
		UseEM:            true,
		Mult:             mult * c.c6CoreMult(),
		IgnoreDefPercent: 1,
		HitlagHaltFrames: halt * 60,
		HitlagFactor:     0.01,
		IsDeployable:     true,
	}
	c.Core.QueueAttack(ai, combat.NewCircleHitOnTarget(c.Core.Combat.PrimaryTarget(), nil, partnerHitRadius), delay, delay)
}
