package vesna

import (
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/modifier"
)

const (
	c1Key       = "vesna-c1"
	c1Bonus     = 0.2
	c2Key       = "vesna-c2"
	c2Atk       = 0.4
	c6Key       = "vesna-c6"
	c6Elevation = 0.2
)

// c1Init: in Armed for Action, Vesna's Stellar Swirl DMG (her Spirit Blades and her reaction contributions) +20%.
func (c *char) c1Init() {
	if c.Base.Cons < 1 {
		return
	}
	c.AddReactBonusMod(character.ReactBonusMod{
		Base: modifier.NewBase(c1Key, -1),
		Amount: func(ai info.AttackInfo) float64 {
			if ai.AttackTag != attacks.AttackTagDirectStellarSwirl && ai.AttackTag != attacks.AttackTagReactionStellarSwirl {
				return 0
			}
			if !c.inMode() {
				return 0
			}
			return c1Bonus
		},
	})
}

// c2Init: ATK +40% at the maximum Disciplinary Action stacks (needs A1). Entering the mode grants every stack
// (artOfVictory). A landing Spirit Blade reads the stacks it carries.
func (c *char) c2Init() {
	if c.Base.Cons < 2 || c.Base.Ascension < 1 {
		return
	}
	m := make([]float64, attributes.EndStatType)
	m[attributes.ATKP] = c2Atk
	c.AddStatMod(character.StatMod{
		Base:         modifier.NewBase(c2Key, -1),
		AffectedStat: attributes.ATKP,
		Amount: func() []float64 {
			n := c.bladeStacks
			if n < 0 {
				n = len(c.liveStacks())
			}
			if n < a1MaxStacks {
				return nil
			}
			return m
		},
	})
}

// c6Init: Vesna's Stellar Swirl DMG is elevated by 20%. Windborne Sword: Transpose is in skill.go.
func (c *char) c6Init() {
	if c.Base.Cons < 6 {
		return
	}
	c.Core.Events.Subscribe(event.OnEnemyHit, func(args ...any) {
		atk := args[1].(*info.AttackEvent)
		if atk.Info.ActorIndex == c.Index() && atk.Info.AttackTag.IsStellarDirect() {
			atk.Info.Elevation += c6Elevation
		}
	}, c6Key+"-elevation")
	c.Core.Events.Subscribe(event.OnSpecialReactionAttack, func(args ...any) {
		atk := args[1].(*info.AttackEvent)
		if atk.Info.ActorIndex == c.Index() && atk.Info.AttackTag.IsStellarReact() {
			atk.Info.Elevation += c6Elevation
		}
	}, c6Key+"-reaction")
}
