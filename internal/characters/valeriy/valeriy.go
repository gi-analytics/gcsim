// Package valeriy implements Valeriy (4-star Electro sword). Talent tables and passive / constellation params:
// Nanoka 10000137.
//
// Impact Momentum: each Skill hit gives 40 (max 100, +30 at C4). A Charged Attack with at least 40 Momentum, or a
// Normal Attack in the 0.8s window after the Skill or Burst animation, is the Direct-Fire Mortar: it consumes all
// Momentum and grants 15 Offensive Directive stacks.
//
// Choices this port makes:
//   - Frames are rounded to whole frames from the press.
//   - The Burst funnel uses one fixed launch pattern per 2s cycle (0, 0.61, 1.22s). A launch within 0.9s of the last
//     targeted launch flies to a random point instead: 11 targeted shells always hit and apply Electro (2s / [1,0]
//     group); the 10 random-point shells are kept as expected value (8/30 of the damage, no Electro, no C6 debuff).
//   - The Mortar and his attacks use ordinary hitlag (not deployable).
package valeriy

import (
	"errors"

	tmpl "github.com/genshinsim/gcsim/internal/template/character"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/core/player/shield"
)

const (
	normalHitNum = 3

	momentumMax       = 100.0
	momentumC4Max     = 30.0
	momentumMortarMin = 40.0
	momentumSkill     = 40.0
	c1FirstSkillMult  = 2.5

	// passive / constellation params (Nanoka)
	a1Gain     = 5.0
	a1Cap      = 80.0
	a4Electro  = 0.003
	a4SSC      = 0.009
	c1Energy   = 6.0
	c1ICD      = 15 * 60
	c1PerTen   = 1.5
	c2ShieldAt = 0.08
	c2EM       = 100.0
	c2Overflow = 20.0
	c2Dur      = 18 * 60
	c4Ratio    = 0.3
	c6Dmg      = 1.0
	c6Dur      = 7 * 60
	c6CR       = 0.1
	c6CD       = 0.4

	directiveStacks = 15
	directiveDur    = 18 * 60
)

type char struct {
	*tmpl.Character

	momentum   float64
	firstSkill bool

	windowStart int
	windowEnd   int

	shield         *shield.Tmpl
	shieldOverflow float64

	a1Start  int
	a1End    int
	a1Gained float64

	stacks            int
	directiveEnd      int
	directiveConsumed float64
}

func NewChar(s *core.Core, w *character.CharWrapper, _ info.CharacterProfile) error {
	c := char{}
	c.Character = tmpl.NewWithWrapper(s, w)

	c.EnergyMax = 60
	c.NormalHitNum = normalHitNum
	c.NormalCon = 3
	c.SkillCon = 5

	c.firstSkill = true
	c.windowStart = -1
	c.windowEnd = -1
	c.a1Start = -1
	c.a1End = -1
	c.directiveEnd = -1

	w.Character = &c
	return nil
}

func (c *char) Init() error {
	c.a1Init()
	c.directiveInit()
	c.c6Init()
	return nil
}

func (c *char) efficiency() float64 {
	if c.Base.Cons >= 4 {
		return 1 + c4Ratio
	}
	return 1
}

func (c *char) maxMomentum() float64 {
	if c.Base.Cons >= 4 {
		return momentumMax + momentumC4Max
	}
	return momentumMax
}

// gain adds Momentum and returns the amount over the maximum. With C2 and feedLive, the excess raises the live
// Supercharged Shield by 8% ATK per point, at most 20 points per shield.
func (c *char) gain(amount float64, feedLive bool) float64 {
	over := max(0, c.momentum+amount-c.maxMomentum())
	c.momentum = min(c.maxMomentum(), c.momentum+amount)
	if c.Base.Cons < 2 || over <= 0 || !feedLive || c.shield == nil {
		return over
	}
	if c.Core.Player.Shields.Get(shield.ValeriySkill) != c.shield {
		return over
	}
	used := min(over, c2Overflow-c.shieldOverflow)
	if used <= 0 {
		return over
	}
	c.shieldOverflow += used
	c.shield.HP += used * c2ShieldAt * c.TotalAtk()
	return over
}

func (c *char) NextQueueItemIsValid(k keys.Char, a action.Action, p map[string]int) error {
	if k == c.Base.Key {
		switch a {
		case action.ActionLowPlunge, action.ActionHighPlunge, action.ActionAim:
			return errors.New("valeriy: only Normal Attacks, Charged Attack / Mortar, Skill and Burst are implemented")
		case action.ActionCharge:
			// The Mortar replaces the Charged Attack and needs no Normal before it; a Physical Charged Attack keeps the
			// usual sword rule.
			if c.momentum >= momentumMortarMin {
				return nil
			}
		}
	}
	return c.Character.NextQueueItemIsValid(k, a, p)
}

func (c *char) Condition(fields []string) (any, error) {
	switch fields[0] {
	case "momentum":
		return c.momentum, nil
	case "directive":
		if c.Core.F >= c.directiveEnd {
			return 0, nil
		}
		return c.stacks, nil
	default:
		return c.Character.Condition(fields)
	}
}
