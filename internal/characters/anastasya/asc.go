package anastasya

import (
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/glog"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/modifier"
	"github.com/genshinsim/gcsim/pkg/reactable"
)

// Passive params (Nanoka 7.2.54): A1 [0.12, 20, 8], A4 [1, 0.1], Stellar Jubilee [8, 0.007, 0.14].
const (
	a1CritDMG      = 0.12
	a4SSwCD        = 60 // 1s
	a4SSwMultDelta = 0.1
	a4VortexStacks = 3
	a4PolestarInit = 1
	a4PolestarAdd  = 1
	a4PolestarBuff = 5 * 60
	jubileePer100  = 0.007
	jubileeCap     = 0.14

	accoladesKey = "anastasya-accolades"
	jubileeKey   = "anastasya-stellar-base"
)

// memberSealed: Love seals Anastasya (until 8s after her seal is full, or after the handler ends or Triumph if it never is), Honor
// seals the teammates (until 8s after Doom is ready or the seal ends).
func (c *char) memberSealed(i int) bool {
	if i == c.Index() {
		return c.Core.F < c.sharingEnd
	}
	return c.Core.F < c.sealedEnd[i]
}

// sharingFactor: an unsealed member gets (party + casterSealed*(C1 share - 1)) / unsealed members' worth of
// Accolades; a sealed member gets none, or at C1 keeps its own.
func (c *char) sharingFactor(owner int) float64 {
	if c.memberSealed(owner) {
		if c.Base.Cons >= 1 {
			return 1
		}
		return 0
	}
	n := len(c.Core.Player.Chars())
	unsealed := 0
	for i := range n {
		if !c.memberSealed(i) {
			unsealed++
		}
	}
	share := float64(n)
	if c.memberSealed(c.Index()) {
		if c.Base.Cons >= 1 {
			share += c1ShareBonus - 1
		}
	}
	return share / float64(max(1, unsealed))
}

func (c *char) accoladesScale() float64 {
	if c.Base.Cons >= 4 {
		return 1 + c4AccoladesBonus
	}
	return 1
}

// A1 The Radiant Reign of Night: Accolades, +12% CRIT DMG to the party for 20s after either Skill, shared by
// Sealed state.
func (c *char) a1Init() {
	if c.Base.Ascension < 1 {
		return
	}
	for i, char := range c.Core.Player.Chars() {
		m := make([]float64, attributes.EndStatType)
		char.AddStatMod(character.StatMod{
			Base:         modifier.NewBase(accoladesKey+"-cd", -1),
			AffectedStat: attributes.CD,
			Amount: func() []float64 {
				if i == c.Index() && c.virtualHit {
					m[attributes.CD] = a1CritDMG * float64(len(c.Core.Player.Chars())) * c.accoladesScale()
					return m
				}
				if c.Core.F >= c.accoladesEnd {
					return nil
				}
				m[attributes.CD] = a1CritDMG * c.accoladesScale() * c.sharingFactor(i)
				return m
			},
		})
	}
}

// Stellar Jubilee: Superconduct / Cryo Swirl become Stellar-Conduct / Stellar Swirl, and party Stellar Glimmer base
// DMG +0.7% per 100 of Anastasya's ATK (max 14%).
func (c *char) jubileeInit() {
	c.Core.Flags.Custom[reactable.StellarConductEnableKey] = 1
	c.Core.Flags.Custom[reactable.StellarSwirlEnableKey] = 1
	bonus := func() float64 { return min(c.TotalAtk()/100*jubileePer100, jubileeCap) }
	c.Core.Events.Subscribe(event.OnEnemyHit, func(args ...any) {
		atk := args[1].(*info.AttackEvent)
		if !atk.Info.AttackTag.IsStellarDirect() {
			return
		}
		atk.Info.BaseDmgBonus += bonus()
	}, jubileeKey)
	c.Core.Events.Subscribe(event.OnSpecialReactionAttack, func(args ...any) {
		atk := args[1].(*info.AttackEvent)
		if !atk.Info.AttackTag.IsStellarReact() {
			return
		}
		atk.Info.BaseDmgBonus += bonus()
	}, jubileeKey+"-reaction")
}

// A4 Lament for the Lost: the Polestar Field grants 1 stack at creation and +1 at every later grant (5s buff);
// a new Stellar Vortex starts at Level 2 (3 stacks) once per 1s; every Stellar Swirl contribution multiplier and every direct
// Stellar Swirl hit is x1.1.
func (c *char) a4Init() {
	if c.Base.Ascension < 4 {
		return
	}
	f := c.Core.Flags.Custom
	f[reactable.PolestarInitStacksKey] = a4PolestarInit
	f[reactable.PolestarExtraStacksKey] = a4PolestarAdd
	f[reactable.PolestarBuffDurKey] = a4PolestarBuff
	f[reactable.StellarSwirlMultDeltaKey] = a4SSwMultDelta
	f[reactable.StellarVortexInitStacksKey] = a4VortexStacks
	f[reactable.StellarVortexInitCDKey] = a4SSwCD
	c.Core.Events.Subscribe(event.OnEnemyHit, func(args ...any) {
		atk := args[1].(*info.AttackEvent)
		if atk.Info.AttackTag != attacks.AttackTagDirectStellarSwirl {
			return
		}
		atk.Info.Mult *= 1 + a4SSwMultDelta
		if c.Core.Flags.LogDebug {
			c.Core.Log.NewEvent("anastasya a4 direct stellar swirl", glog.LogCharacterEvent, c.Index()).Write("mult", atk.Info.Mult)
		}
	}, "anastasya-a4-ssw")
}
