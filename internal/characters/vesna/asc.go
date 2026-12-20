package vesna

import (
	"slices"

	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/modifier"
	"github.com/genshinsim/gcsim/pkg/reactable"
)

const (
	// A1 Rite of Spring's Procession: Disciplinary Action, independent 20s stacks (max 6), +10% Spirit Blade DMG each.
	a1StackDuration = 20 * 60
	a1MaxStacks     = 6
	a1PerStack      = 0.1

	// A4 Truth Prevails: while Radiance: Stellar Swirl is active, ATK +6% per Cryo / Anemo party member and EM +25 per
	// other member (C4: x3).
	a4AtkPer = 0.06
	a4EMPer  = 25.0
	a4Key    = "vesna-truth-prevails"

	// Stellar Jubilee: every Stellar Swirl hit gains base DMG of 0.7% per 100 of Vesna's ATK, at most 14%.
	jubileePer100 = 0.007
	jubileeCap    = 0.14
	jubileeKey    = "vesna-stellar-jubilee"
)

// liveStacks: the unexpired Disciplinary Action stacks (expiry frames).
func (c *char) liveStacks() []int {
	c.stacks = slices.DeleteFunc(c.stacks, func(end int) bool { return c.Core.F >= end })
	return c.stacks
}

// gainStack: one Disciplinary Action stack; at the cap the oldest is dropped.
func (c *char) gainStack() {
	if c.Base.Ascension < 1 {
		return
	}
	s := append(c.liveStacks(), c.Core.F+a1StackDuration)
	slices.SortFunc(s, func(a, b int) int { return b - a })
	if len(s) > a1MaxStacks {
		s = s[:a1MaxStacks]
	}
	c.stacks = s
}

// bladeStackCount: the stacks a Spirit Blade summoned in field stint `stint` reads as it lands: the live stacks while
// that stint lasts, the stacks Vesna had when that stint ended (still unexpired) after one swap-out, else none.
func (c *char) bladeStackCount(stint int) int {
	switch stint {
	case c.stint:
		return len(c.liveStacks())
	case c.stint - 1:
		n := 0
		for _, end := range c.parked {
			if c.Core.F < end {
				n++
			}
		}
		return n
	}
	return 0
}

// a1Init: the Spirit Blade bonus is applied as each blade lands (landBlade).
func (c *char) a1Init() {}

func (c *char) a4Init() {
	if c.Base.Ascension < 4 {
		return
	}
	cryoAnemo := 0
	chars := c.Core.Player.Chars()
	for _, ch := range chars {
		if ch.Base.Element == attributes.Cryo || ch.Base.Element == attributes.Anemo {
			cryoAnemo++
		}
	}
	others := len(chars) - cryoAnemo
	k := 1.0
	if c.Base.Cons >= 4 {
		k = 3
	}
	m := make([]float64, attributes.EndStatType)
	c.AddStatMod(character.StatMod{
		Base:         modifier.NewBase(a4Key, -1),
		AffectedStat: attributes.NoStat,
		Amount: func() []float64 {
			if !c.radiance() {
				return nil
			}
			m[attributes.ATKP] = a4AtkPer * k * float64(cryoAnemo)
			m[attributes.EM] = a4EMPer * k * float64(others)
			return m
		},
	})
}

// jubileeInit: party Cryo Swirls become Stellar Swirls, and every Stellar Swirl hit (any member's) gains base DMG
// from Vesna's ATK.
func (c *char) jubileeInit() {
	c.Core.Flags.Custom[reactable.StellarSwirlEnableKey] = 1
	bonus := func() float64 { return min(c.TotalAtk()/100*jubileePer100, jubileeCap) }
	c.Core.Events.Subscribe(event.OnEnemyHit, func(args ...any) {
		atk := args[1].(*info.AttackEvent)
		if atk.Info.AttackTag != attacks.AttackTagDirectStellarSwirl {
			return
		}
		atk.Info.BaseDmgBonus += bonus()
	}, jubileeKey)
	c.Core.Events.Subscribe(event.OnSpecialReactionAttack, func(args ...any) {
		atk := args[1].(*info.AttackEvent)
		if atk.Info.AttackTag != attacks.AttackTagReactionStellarSwirl {
			return
		}
		atk.Info.BaseDmgBonus += bonus()
	}, jubileeKey+"-reaction")
}
