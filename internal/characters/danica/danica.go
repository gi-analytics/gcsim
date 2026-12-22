// Package danica implements Danica (7.3, V3 kit). Talent tables and passive / constellation params: Nanoka 10000147
// (7.2.53 and 7.2.54 agree). The on-field Will to Purge windups are pessimistic defaults, kept on purpose.
// Those durations already contain her own hitlag, so her attacks are HitlagTimersOnly: hitlag reaches the enemy and
// her timers but does not lengthen her actions.
package danica

import (
	"errors"

	tmpl "github.com/genshinsim/gcsim/internal/template/character"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
)

const (
	normalHitNum = 4
	willMax      = 100
)

type char struct {
	*tmpl.Character

	// Storm Anchor
	anchorSrc int // token of the current Anchor
	anchorEnd int // frame the Anchor ends; alive while F < anchorEnd
	will      int // Will to Cleanse

	// Attendant forms
	guard      bool // Maid: Royal Guard
	cleaner    bool // Maid: Cleaner
	skip       int  // Cleaner Normal skips (chain restarts at N(skip+1))
	purgeCount int
	a4Stacks   int
	filled     bool // Burst Will fill used for this Cleaner

	swappedIn bool // swapped in and no own action yet

	// Burst
	burstSrc    int
	burstEnd    int
	burstActive bool // team ATK on (Burst + Royal Guard + StarMode)
	burstAtk    float64
	starMode    bool

	// constellations
	c1Ready      int
	c2Used       bool
	c2PendingEnd int
	postEntryEnd int
	empowerUntil int
	quills       []int

	aegis        *aegisShield
	cleanerAegis bool
}

func NewChar(s *core.Core, w *character.CharWrapper, _ info.CharacterProfile) error {
	c := char{}
	c.Character = tmpl.NewWithWrapper(s, w)

	c.EnergyMax = 60
	c.NormalHitNum = normalHitNum
	c.BurstCon = 3
	c.SkillCon = 5

	c.anchorEnd = -1
	c.burstEnd = -1
	c.c1Ready = -1
	c.c2PendingEnd = -1
	c.postEntryEnd = -1
	c.empowerUntil = -1

	w.Character = &c
	return nil
}

func (c *char) Init() error {
	c.quills = make([]int, len(c.Core.Player.Chars()))
	c.swapInit()
	c.offFieldInit()
	c.a4Init()
	c.stellarInit()
	c.burstInit()
	c.c2Init()
	c.c4Init()
	c.c6Init()
	return nil
}

func (c *char) alive() bool { return c.Core.F < c.anchorEnd }

func (c *char) swapInit() {
	c.Core.Events.Subscribe(event.OnCharacterSwap, func(args ...any) {
		prev := args[0].(int)
		next := args[1].(int)
		if prev == c.Index() && next != c.Index() {
			if c.cleanerAegis {
				// C4: the Cleaner Royal Aegis ends when Danica leaves the field
				c.endAegis()
			}
			// C2: so does the post-Entry window
			c.postEntryEnd = -1
		}
		if next != c.Index() {
			return
		}
		c.swappedIn = true
		// C2: a swap-in opens C2_EntryPending (3s), once per combat; that Entry can summon the Anchor itself
		if c.Base.Cons >= 2 && !c.c2Used {
			c.c2PendingEnd = c.Core.F + c2EntryPending
		}
	}, "danica-swap")
	c.Core.Events.Subscribe(event.OnActionExec, func(args ...any) {
		if args[0].(int) != c.Index() {
			return
		}
		if args[1].(action.Action) == action.ActionSwap {
			return
		}
		c.swappedIn = false
	}, "danica-entering")
}

func (c *char) NextQueueItemIsValid(k keys.Char, a action.Action, p map[string]int) error {
	if k == c.Base.Key && a == action.ActionCharge && c.alive() && !c.c2HoldReady() {
		return errors.New("danica: no Charged Attack while the Storm Anchor is present (the text converts only Normal Attacks)")
	}
	if k == c.Base.Key && (a == action.ActionLowPlunge || a == action.ActionHighPlunge) {
		return errors.New("danica: plunging attacks are not implemented")
	}
	return c.Character.NextQueueItemIsValid(k, a, p)
}

func (c *char) ActionReady(a action.Action, p map[string]int) (bool, action.Failure) {
	if a == action.ActionSkill {
		switch c.skillMode() {
		case modeEntry, modePurge, modeC2Entry, modeEmpowered:
			return true, action.NoFailure
		}
	}
	return c.Character.ActionReady(a, p)
}

func (c *char) Condition(fields []string) (any, error) {
	switch fields[0] {
	case "will":
		return c.will, nil
	case "anchor":
		return c.alive(), nil
	case "guard":
		return c.guard, nil
	case "cleaner":
		return c.cleaner, nil
	case "purge-count":
		return c.purgeCount, nil
	case "skip":
		return c.skip, nil
	default:
		return c.Character.Condition(fields)
	}
}
