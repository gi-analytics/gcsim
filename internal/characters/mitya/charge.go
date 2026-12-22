package mitya

import (
	"math"

	"github.com/genshinsim/gcsim/internal/frames"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/glog"
	"github.com/genshinsim/gcsim/pkg/core/info"
)

var chargeFrames []int

const chargeHitmark = 54

// Gradient Detonation graph, in frames from the Charged Attack input:
// a 12f opening, then a 34f wind-up; the Pre hit lands at 24f. The Beacons left (FingerCount) pick the next Charge clip;
// each clip consumes one Beacon at 0.75 of its length. With one Beacon left the Special (38f) starts, and its Finish
// consumes the last Beacon at 0.70; the action ends with the Special. A single Beacon goes from the wind-up to the
// Special at 0.8 of it.
const (
	gdSpecialBsStart  = 12.0
	gdSpecialBs       = 34.0
	gdSingleToSpecial = 0.8
	gdPreHit          = 24
	gdChargeHit       = 0.75
	gdSpecial         = 38.0
	gdFinishHit       = 0.70
	gdChargeCheck     = 0.25
	gdPredictFrames   = 360
)

var (
	gdChargeFrames = map[int]float64{1: 16, 2: 20, 3: 16, 4: 16}
	gdChargeClip   = map[int]int{2: 2, 3: 3, 4: 4, 5: 3}
	// C6: a set C6 FingerCount picks the clip itself.
	gdC6Clip = map[int]int{1: 1, 2: 2, 3: 3, 4: 4}
)

func init() {
	chargeFrames = frames.InitAbilSlice(75)
}

type detonation struct {
	special   float64 // -1 until the Special starts
	clipStart float64
	finger    int
	clip      int
}

func startDetonation(finger, c6Clip int) detonation {
	if finger == 1 {
		return detonation{special: gdSpecialBsStart + gdSingleToSpecial*gdSpecialBs, finger: 1}
	}
	clip := c6Clip
	if clip == 0 {
		clip = gdChargeClip[finger]
	}
	return detonation{special: -1, clipStart: gdSpecialBsStart + gdSpecialBs, finger: finger, clip: clip}
}

// next: the frame of the next consumption and whether it is the Finish; a non-empty reason when the graph stops.
func (d *detonation) next() (float64, bool, string) {
	if d.special >= 0 {
		return d.special + gdFinishHit*gdSpecial, true, ""
	}
	if d.clip == 0 {
		return 0, false, "no Charge clip for this Beacon count"
	}
	return d.clipStart + gdChargeHit*gdChargeFrames[d.clip], false, ""
}

// afterCharge: a Charge hit consumed a Beacon and `left` remain; one left starts the Special at once.
func (d *detonation) afterCharge(frame float64, left, c6Clip int) string {
	k := d.clip
	d.finger = left
	switch {
	case left == 1:
		d.special = frame
	case left == 0:
		return "no Beacon left inside a Charge clip"
	default:
		d.clipStart += gdChargeFrames[k]
		d.clip = c6Clip
		if d.clip == 0 {
			d.clip = gdChargeClip[left]
		}
	}
	return ""
}

// gradientSchedule predicts the action's end for `beacons` held at the press and Beacons created at `created` frames
// (cap applied), assuming the Charged Attack is held until no Beacon is left. C6 refunds are not predicted (rolls);
// the action follows the real graph as it runs. Returns -1 when the graph stops without a Finish.
func gradientSchedule(beacons int, created []float64, limit int, c6 *c6State) float64 {
	pending := append([]float64(nil), created...)
	n := min(limit, beacons)
	advance := func(frame float64) {
		for len(pending) > 0 && pending[0] <= frame+1e-9 {
			pending = pending[1:]
			n = min(limit, n+1)
		}
	}
	advance(gdSpecialBsStart)
	if n == 0 {
		return -1
	}
	var s c6State
	if c6 != nil {
		s = *c6
	}
	d := startDetonation(n, s.clip())
	for {
		frame, finish, why := d.next()
		if why != "" {
			return -1
		}
		advance(frame)
		if n == 0 {
			return -1
		}
		s.bookkeep(false, false, n, limit)
		n--
		if finish {
			return d.special + gdSpecial
		}
		if d.afterCharge(frame, n, s.clip()) != "" {
			return -1
		}
	}
}

func (c *char) ChargeAttack(p map[string]int) (action.Info, error) {
	if c.gradientReady() {
		return c.gradientDetonation(), nil
	}
	ai := info.AttackInfo{
		ActorIndex: c.Index(),
		Abil:       "Charge",
		AttackTag:  attacks.AttackTagExtra,
		ICDTag:     attacks.ICDTagNone,
		ICDGroup:   attacks.ICDGroupDefault,
		StrikeType: attacks.StrikeTypeDefault,
		Element:    attributes.Electro,
		Durability: 25,
		Mult:       charge[c.TalentLvlAttack()],
	}
	c.Core.QueueAttack(ai, combat.NewCircleHitOnTarget(c.Core.Combat.PrimaryTarget(), nil, 3), chargeHitmark, chargeHitmark)
	return action.Info{
		Frames:          frames.NewAbilFunc(chargeFrames),
		AnimationLength: chargeFrames[action.InvalidAction],
		CanQueueAfter:   chargeHitmark,
		State:           action.ChargeAttackState,
	}, nil
}

// gradientDetonation: his own Overloaded Core with at least one Beacon. The graph runs on his hitlag clock
// (QueueCharTask); the Beacon / Core timers run on the field clock.
// Its frames count from a neutral input; out of a Normal there is no ExtraAttack_BS opening (attackToGradient), so that
// input lies gdSpecialBsStart before the press (lead).
func (c *char) gradientDetonation() action.Info {
	lead := 0.0
	if c.Core.Player.CurrentState() == action.NormalAttackState {
		lead = gdSpecialBsStart
	}
	limit := c.beaconCap()
	var c6 *c6State
	if c.Base.Cons >= 6 {
		c6 = &c.c6
	}
	created := c.pendingCreations(gdPredictFrames)
	for i := range created {
		created[i] += lead
	}
	predicted := gradientSchedule(c.count(), created, limit, c6)
	placed := predicted >= 0
	end := predicted
	if !placed {
		end = float64(chargeFrames[action.InvalidAction]) + lead
	}
	press := c.Core.F
	stall := func(why string) {
		c.Core.Log.NewEvent("mitya gradient detonation stopped early", glog.LogCharacterEvent, c.Index()).
			Write("press", press).Write("reason", why)
	}

	// cur is the graph frame of the running step. A step queued right after a hit landed waits out that hit's hitlag:
	// QueueCharTask extends only the tasks queued before the hit.
	cur := 0
	frozen := 0
	atFrame := func(frame float64, fn func()) {
		f := int(math.Round(frame - lead))
		c.QueueCharTask(func() {
			cur = f
			frozen = 0
			fn()
		}, max(0, f-cur)+frozen)
	}
	ap := combat.NewCircleHitOnTarget(c.Core.Combat.PrimaryTarget(), nil, 3)

	// Checks run at the input, the wind-up start and each Charge clip.
	c.prolong()
	atFrame(gdSpecialBsStart, func() {
		c.prolong()
		pre := info.AttackInfo{
			ActorIndex:       c.Index(),
			Abil:             "Gradient Detonation",
			AttackTag:        attacks.AttackTagExtra,
			ICDTag:           attacks.ICDTagMityaPartner,
			ICDGroup:         attacks.ICDGroupDefault,
			StrikeType:       attacks.StrikeTypeDefault,
			Element:          attributes.Electro,
			Durability:       25,
			Mult:             gradientPre[c.TalentLvlAttack()],
			HitlagHaltFrames: 0.02 * 60,
			HitlagFactor:     0.05,
		}
		c.Core.QueueAttack(pre, ap, gdPreHit-int(gdSpecialBsStart), gdPreHit-int(gdSpecialBsStart))
		n := c.count()
		if n == 0 {
			stall("no Beacon at the wind-up start")
			return
		}
		d := startDetonation(n, c.c6.clipIf(c.Base.Cons >= 6))
		var step func()
		step = func() {
			frame, finish, why := d.next()
			if why != "" {
				stall(why)
				return
			}
			// Hold the action to one frame past the next consumption; once the Finish is known, end it with the Special.
			hold := frame + 1
			if finish {
				hold = d.special + gdSpecial
			}
			if placed && (finish || hold > end) {
				end = hold
			}
			if !finish {
				atFrame(d.clipStart+gdChargeCheck*gdChargeFrames[d.clip], c.prolong)
			}
			atFrame(frame, func() {
				if c.count() == 0 {
					stall("a Beacon expired before the next consumption")
					return
				}
				if c.c6Consume(!c.steady && c.coreUp(), c.count()) {
					c.createBeacon()
				}
				c.beacons = c.count() - 1
				halt := 0.02
				if finish {
					halt = 0.04
				}
				ai := info.AttackInfo{
					ActorIndex:       c.Index(),
					Abil:             "Gradient Detonation" + stellarConductText,
					AttackTag:        attacks.AttackTagDirectStellarConduct,
					ICDTag:           attacks.ICDTagNone,
					ICDGroup:         attacks.ICDGroupDefault,
					StrikeType:       attacks.StrikeTypeDefault,
					Element:          attributes.Electro,
					Durability:       0,
					UseEM:            true,
					Mult:             gradientSSC[c.TalentLvlAttack()],
					IgnoreDefPercent: 1,
					HitlagHaltFrames: halt * 60,
					HitlagFactor:     0.01,
				}
				c.Core.QueueAttack(ai, ap, 0, 0)
				if c.Core.Flags.EnableHitlag {
					frozen = int(math.Ceil(ai.HitlagHaltFrames * (1 - ai.HitlagFactor)))
				}
				c.consume(1)
				if finish {
					return
				}
				if why := d.afterCharge(frame, c.beacons, c.c6.clipIf(c.Base.Cons >= 6)); why != "" {
					stall(why)
					return
				}
				step()
			})
		}
		step()
	})

	return action.Info{
		Frames:          func(action.Action) int { return int(math.Round(end - lead)) },
		AnimationLength: 600,
		CanQueueAfter:   gdPreHit - int(lead),
		State:           action.ChargeAttackState,
	}
}
