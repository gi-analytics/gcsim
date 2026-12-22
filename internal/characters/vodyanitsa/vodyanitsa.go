// Package vodyanitsa implements Vodyanitsa (5-star Hydro catalyst). Talent tables and passive / constellation
// params: Nanoka 10000140.
//
// Skill (tap only): a Hydro hit and the Song of Ages Past (16s, 25s at C2): a Horn of Spring's Call hit every 3s and
// healing of the active character every 1.5s. Skill and Horn hits lower Hydro / Cryo RES for 6s. The Burst deals
// more DMG while the Song lasts.
//
// Choices this port makes:
//   - Frames are rounded to whole frames from the press: the Song starts 32f after the press, the cast hit lands at
//     37f, the first Horn at 225f and later ones every 180f.
//   - Wandering Vortex (A1): a vortex created while the Song lasts, or present when it starts, is Wandering. It is
//     the ordinary vortex (same timer, stacks and damage); only its A1 / A4 / C2 effects differ.
//   - A4 on a Stellar Swirl or a vortex detonation spends at most one stack per pool and reaction attack: Lead Vocal
//     for the active contributor's share, Chorus for the off-field shares. The flat is added after the reaction factor.
//   - Normal / Charged / Plunging Attacks and the hold Skill are not implemented.
package vodyanitsa

import (
	"errors"

	tmpl "github.com/genshinsim/gcsim/internal/template/character"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
)

const (
	// passive / constellation params (Nanoka)
	a1AnemoShred    = 0.35
	a1ShredDur      = 6 * 60
	a1RadianceExtra = 4 * 60
	alterMarkTail   = 5 * 60

	a4Lead      = 25
	a4Chorus    = 10
	a4MinHP     = 40000.0
	a4SSWStep   = 260.0
	a4FlatStep  = 140.0
	a4SSWCap    = 6500.0
	a4FlatCap   = 3500.0
	a4Duration  = 30 * 60
	a4StartDiff = 43 - fireFrame // stacks start 43f after the press

	c1Ratio  = 0.008
	c1Dur    = 5 * 60
	c1Think  = 90 // 1.5s
	c2Water  = 0.5
	c2SSW    = 0.6
	c2Dur    = 5 * 60
	c2Song   = 9 * 60
	c4Low    = 0.4
	c4Heal   = 0.5
	c4HP     = 0.2
	c4Dur    = 6 * 60
	c4Max    = 3
	c6Elev   = 0.25
	c6Damage = 0.6
)

// a4Share is one pool's part in a reaction attack.
type a4Share struct {
	decided bool
	flat    float64
}

type char struct {
	*tmpl.Character

	songToken int
	songEnd   int

	// A1
	wandering      bool
	wanderingSeen  bool
	lastDetonation int

	// A4
	lead      int
	chorus    int
	stacksEnd int
	sswAttack int // count of Stellar Swirl reactions (the attack identity)
	spentID   int // last reaction attack decided
	spentKind int // 0 Stellar Swirl, 1 detonation
	// that attack's shares: 0 the active contributor (Lead Vocal), 1 the off-field contributors (Chorus)
	spentShares [2]a4Share

	// cons
	c1Token int
	c1End   int
	c1From  int
	c1Value float64
	c2End   int
	c4Ends  []int
}

func NewChar(s *core.Core, w *character.CharWrapper, _ info.CharacterProfile) error {
	c := char{}
	c.Character = tmpl.NewWithWrapper(s, w)

	c.EnergyMax = 60
	c.NormalHitNum = 1
	c.SkillCon = 3
	c.BurstCon = 5

	c.songEnd = -1
	c.lastDetonation = -1
	c.stacksEnd = -1
	c.spentID = -1
	c.c1End = -1
	c.c2End = -1

	w.Character = &c
	return nil
}

func (c *char) Init() error {
	c.a1Init()
	c.a4Init()
	c.c1Init()
	c.c2Init()
	c.c4Init()
	c.c6Init()
	return nil
}

func (c *char) song() bool { return c.Core.F < c.songEnd }

func (c *char) NextQueueItemIsValid(k keys.Char, a action.Action, p map[string]int) error {
	if k == c.Base.Key {
		switch a {
		case action.ActionAttack, action.ActionCharge, action.ActionLowPlunge, action.ActionHighPlunge, action.ActionAim:
			return errors.New("vodyanitsa: only the tap Skill and the Burst are implemented")
		case action.ActionSkill:
			if p["hold"] != 0 {
				return errors.New("vodyanitsa: the hold Skill is not implemented")
			}
		}
	}
	return c.Character.NextQueueItemIsValid(k, a, p)
}

func (c *char) Condition(fields []string) (any, error) {
	switch fields[0] {
	case "song":
		return c.song(), nil
	case "wandering":
		return c.wandering, nil
	case "lead":
		return c.lead, nil
	case "chorus":
		return c.chorus, nil
	default:
		return c.Character.Condition(fields)
	}
}
