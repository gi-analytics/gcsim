// Package mitya implements Mitya (7.3). Talent values: Nanoka 7.2.54.
package mitya

import (
	"errors"

	tmpl "github.com/genshinsim/gcsim/internal/template/character"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/reactable"
)

type char struct {
	*tmpl.Character

	// Detection Core. coreEnd is an absolute frame; the Core is up while Core.F < coreEnd.
	coreEnd         int
	coreSrc         int
	steady          bool
	changeWindowEnd int
	lastSwitch      int
	tickSrc         int

	// Gradient Beacons share one lifetime (beaconEnd); the count reads 0 once it runs out.
	beacons   int
	beaconEnd int
	beaconSrc int
	consumed  int // toward C4
	lifetime  int

	// Beacon charge timer in 0.1s steps (integers: tenths of progress, steps left).
	progress      int
	stepsLeft     int
	charging      bool
	nextTick      int
	reactionReady int

	burstMade []int // frames of the last Burst's Beacons

	// A4 CRIT Rate stacks.
	critStacks int
	critUntil  int

	c6 c6State
}

func NewChar(s *core.Core, w *character.CharWrapper, _ info.CharacterProfile) error {
	c := char{}
	c.Character = tmpl.NewWithWrapper(s, w)

	c.EnergyMax = 60
	c.SkillCon = 3
	c.NormalCon = 5
	c.NormalHitNum = normalHitNum

	w.Character = &c

	return nil
}

func (c *char) Init() error {
	c.lifetime = beaconLifetime
	if c.Base.Ascension >= 4 {
		c.lifetime = beaconLifetimeA4
	}
	// Stellar Jubilee: Superconduct becomes Stellar-Conduct, and Beacons replace the Starlight Prism, so the
	// reaction itself no longer creates the Polestar Field: Beacon creation and lifetime hold it.
	c.Core.Flags.Custom[reactable.StellarConductEnableKey] = 1
	c.Core.Flags.Custom[reactable.PolestarFieldByOwnerKey] = 1

	c.jubileeInit()
	c.beaconChargeInit()
	c.openingInit()
	c.a1Init()
	c.a4Init()
	c.c1Init()
	c.c2Init()
	c.c6Init()
	return nil
}

func (c *char) coreUp() bool { return c.Core.F < c.coreEnd }

func (c *char) count() int {
	if c.Core.F < c.beaconEnd {
		return c.beacons
	}
	return 0
}

func (c *char) beaconCap() int {
	if c.Base.Cons >= 1 {
		return beaconCapC1
	}
	return beaconCap
}

// gradientReady: his own Overloaded Core is up and he holds a Beacon.
func (c *char) gradientReady() bool {
	return c.coreUp() && !c.steady && c.count() >= 1
}

// noOpeningKey: he is still in the end of his Burst or in his held Skill, where a press does not start the Charged
// Attack's opening. Any other action or a swap ends it; a Core switch has no animation and leaves it.
const noOpeningKey = "mitya-no-opening"

func (c *char) openingInit() {
	c.Core.Events.Subscribe(event.OnActionExec, func(args ...any) {
		if args[0].(int) != c.Index() {
			return
		}
		switch args[1].(action.Action) {
		case action.ActionAttack, action.ActionDash, action.ActionJump, action.ActionWalk:
			c.DeleteStatus(noOpeningKey)
		}
	}, "mitya-no-opening")
	c.Core.Events.Subscribe(event.OnCharacterSwap, func(...any) {
		c.DeleteStatus(noOpeningKey)
	}, "mitya-no-opening-swap")
}

// switchWindow: within 6s of the Core cast, a Skill tap switches the Core state instead of casting.
func (c *char) switchWindow() bool {
	return c.coreUp() && c.Core.F < c.changeWindowEnd
}

func (c *char) ActionReady(a action.Action, p map[string]int) (bool, action.Failure) {
	if a == action.ActionSkill && c.switchWindow() && p["hold"] == 0 {
		// A switch is locked for 1.5s after the cast and after the previous switch.
		if c.Core.F < c.lastSwitch+changeCooldown {
			return false, action.SkillCD
		}
		return true, action.NoFailure
	}
	return c.Character.ActionReady(a, p)
}

func (c *char) ActionStam(a action.Action, p map[string]int) float64 {
	if a == action.ActionCharge {
		if _, ready := c.gradientOpening(); ready {
			return 0
		}
	}
	return c.Character.ActionStam(a, p)
}

func (c *char) NextQueueItemIsValid(k keys.Char, a action.Action, p map[string]int) error {
	if a == action.ActionSkill && p["hold"] > 0 && c.switchWindow() {
		return errors.New("mitya: holding Skill inside the 6s Core-switch window is not modelled")
	}
	return c.Character.NextQueueItemIsValid(k, a, p)
}

func (c *char) Condition(fields []string) (any, error) {
	switch fields[0] {
	case "beacons":
		return c.count(), nil
	case "core":
		if !c.coreUp() {
			return 0, nil
		}
		if c.steady {
			return 1, nil
		}
		return 2, nil
	}
	return c.Character.Condition(fields)
}
