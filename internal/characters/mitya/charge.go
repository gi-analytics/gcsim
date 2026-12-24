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
// a 12f opening, then a 34f wind-up; the Pre hit lands at 24f. The graph follows the Beacon count (FingerCount) as it
// changes: at 0.8 of the wind-up a single Beacon goes to the Special, else the wind-up plays out, and the count at the
// start of each Charge clip picks that clip. Each clip consumes one Beacon at 0.75 of its length. With one Beacon left
// the Special (38f) starts, and its Finish consumes the last Beacon at 0.70; the action ends with the Special.
const (
	gdSpecialBsStart = 12.0
	gdSpecialBs      = 34.0
	gdSpecialGate    = gdSpecialBsStart + 0.8*gdSpecialBs
	gdFirstClip      = gdSpecialBsStart + gdSpecialBs
	gdPreHit         = 24
	gdChargeHit      = 0.75
	gdSpecial        = 38.0
	gdFinishHit      = 0.70
	gdChargeCheck    = 0.25
	gdHoldCheck      = 9 // the hold (0.1s + 0.05s) decides between the plain and the big Charged Attack
	gdPredictFrames  = 360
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

const (
	noClip   = "no Charge clip for this Beacon count"
	noneLeft = "no Beacon left inside a Charge clip"
)

// chargeClip: the Charge clip that starts with `beacons` Beacons on the field; 0 when there is none.
func chargeClip(beacons, c6Clip int) int {
	if c6Clip != 0 {
		return c6Clip
	}
	return gdChargeClip[beacons]
}

// gradientSchedule predicts the frames of the consumptions and the action's end for `beacons` held at the press and
// Beacons created at `created` frames (cap applied), assuming the Charged Attack is held until no Beacon is left. C6
// refunds are not predicted (rolls); the action follows the real graph as it runs. The end is -1 when the graph stops
// without a Finish.
func gradientSchedule(beacons int, created []float64, limit int, c6 *c6State) ([]float64, float64) {
	pending := append([]float64(nil), created...)
	n := min(limit, beacons)
	advance := func(frame float64) {
		for len(pending) > 0 && pending[0] <= frame+1e-9 {
			pending = pending[1:]
			n = min(limit, n+1)
		}
	}
	var hits []float64
	advance(gdSpecialBsStart)
	if n == 0 {
		return hits, -1
	}
	var s c6State
	if c6 != nil {
		s = *c6
	}
	advance(gdSpecialGate)
	special, clipStart := -1.0, gdFirstClip
	if n == 1 {
		special = gdSpecialGate
	}
	for {
		frame, length := special+gdFinishHit*gdSpecial, 0.0
		if special < 0 {
			advance(clipStart)
			clip := chargeClip(n, s.clip())
			if clip == 0 {
				return hits, -1
			}
			length = gdChargeFrames[clip]
			frame = clipStart + gdChargeHit*length
		}
		advance(frame)
		if n == 0 {
			return hits, -1
		}
		s.bookkeep(false, false, n, limit)
		n--
		hits = append(hits, frame)
		if special >= 0 {
			return hits, special + gdSpecial
		}
		switch n {
		case 0:
			return hits, -1
		case 1:
			special = frame
		default:
			clipStart += length
		}
	}
}

func (c *char) ChargeAttack(p map[string]int) (action.Info, error) {
	skipped, ready := c.gradientOpening()
	straight := c.StatusIsActive(noOpeningKey) || c.Core.Player.CurrentState() == action.NormalAttackState
	c.DeleteStatus(noOpeningKey)
	if ready {
		return c.gradientDetonation(float64(skipped), straight), nil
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

// gradientOpening: whether a Charged Attack pressed now is Gradient Detonation, and how many frames of its opening it
// skips. From neutral the press starts the opening and the hold decides gdHoldCheck later. Out of a Normal there is no
// opening (attackToGradient). Straight out of his Burst or held Skill the press starts nothing either: the wind-up
// begins as soon as the hold check passes. A check sees a Beacon on the frame after it is made.
func (c *char) gradientOpening() (int, bool) {
	if c.Core.Player.CurrentState() == action.NormalAttackState {
		return gdSpecialBsStart, c.gradientReady()
	}
	if !c.coreUp() || c.steady {
		return 0, false
	}
	opens := 0
	if c.count() == 0 {
		created := c.pendingCreations(gdPredictFrames)
		if len(created) == 0 {
			return 0, false
		}
		opens = int(created[0]) + 1
	}
	if c.StatusIsActive(noOpeningKey) {
		return gdSpecialBsStart - opens, opens <= gdSpecialBsStart
	}
	check := c.Core.F + gdHoldCheck
	if check >= c.coreEnd {
		return 0, false
	}
	if opens > 0 {
		return 0, opens <= gdHoldCheck
	}
	return 0, check < c.beaconEnd
}

// gradientDetonation: his own Overloaded Core with at least one Beacon. The graph runs on his hitlag clock
// (QueueCharTask); the Beacon / Core timers run on the field clock.
// Its frames count from a neutral input: with `lead` frames of the opening skipped that input lies before the press.
func (c *char) gradientDetonation(lead float64, straight bool) action.Info {
	limit := c.beaconCap()
	var c6 *c6State
	if c.Base.Cons >= 6 {
		c6 = &c.c6
	}
	created := c.pendingCreations(gdPredictFrames)
	for i := range created {
		created[i] += lead
	}
	_, predicted := gradientSchedule(c.count(), created, limit, c6)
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

	// hold keeps the action open to `frame`: a Beacon made during the hold can outlast the predicted end. Once the Finish is
	// known (`exact`) the action ends with its Special.
	hold := func(frame float64, exact bool) {
		if placed && (exact || frame > end) {
			end = frame
		}
	}
	consumeAt := func(frame float64, finish bool, then func()) {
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
			then()
		})
	}
	special := func(start float64) {
		hold(start+gdSpecial, true)
		consumeAt(start+gdFinishHit*gdSpecial, true, func() {})
	}
	var charge func(start float64)
	charge = func(start float64) {
		// The count is read again when the clip starts: the action stays open past that frame.
		hold(start+1, false)
		atFrame(start, func() {
			clip := chargeClip(c.count(), c.c6.clipIf(c.Base.Cons >= 6))
			if clip == 0 {
				stall(noClip)
				return
			}
			length := gdChargeFrames[clip]
			frame := start + gdChargeHit*length
			hold(frame+1, false)
			atFrame(start+gdChargeCheck*length, c.prolong)
			consumeAt(frame, false, func() {
				switch c.beacons {
				case 0:
					stall(noneLeft)
				case 1:
					special(frame)
				default:
					charge(start + length)
				}
			})
		})
	}

	// Checks run when the hold check passes, at the wind-up start and in each Charge clip.
	if straight {
		c.prolong()
	} else {
		c.Core.Tasks.Add(c.prolong, gdHoldCheck)
	}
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
		if c.count() == 0 {
			stall("no Beacon at the wind-up start")
			return
		}
		atFrame(gdSpecialGate, func() {
			if c.count() == 1 {
				special(gdSpecialGate)
			} else {
				charge(gdFirstClip)
			}
		})
	})

	return action.Info{
		Frames:          func(action.Action) int { return int(math.Round(end - lead)) },
		AnimationLength: 600,
		CanQueueAfter:   gdPreHit - int(lead),
		State:           action.ChargeAttackState,
	}
}
