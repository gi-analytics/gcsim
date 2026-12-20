package danica

import (
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/glog"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/modifier"
)

// Constellation params (Nanoka 7.2.54; V3). The C2 text is still pre-V3 (100% / 150%); the params
// are followed.
const (
	c1Energy      = 20
	c1ICD         = 14 * 60
	c1GuardMult   = 1.0 // Burst team ATK ratio and cap x(1+1)
	c1CleanerMult = 1.2 // Will to Purge DMG increase x(1+1.2)

	c2PurgeBonus   = 1.5 // empowered Will to Purge: x(1+1.5)
	c2Quills       = 10
	c2QuillRatio   = 0.8 // flat DMG = 0.8 x Danica ATK per quill hit
	c2CleanerCost  = 2
	c2CleanerRatio = 5.0

	c4Energy = 3
	c4ICDKey = "danica-c4-icd"
	c4ICD    = 3.5 * 60

	c6AnchorElev = 0.15 // param 0 (the text says 20%)
	c6GuardPer   = 1000.0
	c6GuardStep  = 0.1
	c6GuardMax   = 0.4
	c6CritPer    = 500.0
	c6CRStep     = 0.025
	c6CDStep     = 0.25
	c6CRMax      = 0.1
	c6CDMax      = 1.0
)

// C1: 20 Energy on Will to Protect / Will to Purge, once per 14s (one shared cooldown).
func (c *char) c1Energy(src string) {
	if c.Base.Cons < 1 || c.Core.F < c.c1Ready {
		return
	}
	c.c1Ready = c.Core.F + c1ICD
	c.AddEnergy(src, c1Energy)
}

func (c *char) resetQuills() {
	if c.Base.Cons < 2 {
		return
	}
	for i := range c.quills {
		c.quills[i] = c2Quills
	}
}

// C2: while the Anchor is present every member holds quills; each of their Stellar-Conduct hits spends
// one for 0.8 x Danica's ATK flat DMG. Danica's own hits in Cleaner need and spend 2 for 5 x ATK. The
// summon, Entry and the empowered Purge refill every pool. Assumes every member is within range.
func (c *char) c2Init() {
	if c.Base.Cons < 2 {
		return
	}
	c.Core.Events.Subscribe(event.OnEnemyHit, func(args ...any) {
		atk := args[1].(*info.AttackEvent)
		if atk.Info.AttackTag != attacks.AttackTagDirectStellarConduct || !c.alive() {
			return
		}
		owner := atk.Info.ActorIndex
		cost, ratio := 1, c2QuillRatio
		if owner == c.Index() && c.cleaner {
			cost, ratio = c2CleanerCost, c2CleanerRatio
		}
		if c.quills[owner] < cost {
			return
		}
		c.quills[owner] -= cost
		flat := ratio * c.TotalAtk()
		atk.Info.FlatDmg += flat
		if c.Core.Flags.LogDebug {
			c.Core.Log.NewEvent("danica c2 quill", glog.LogCharacterEvent, owner).Write("flat", flat).Write("left", c.quills[owner])
		}
	}, "danica-c2")
}

// C4: while Royal Aegis protects the active character, its Stellar-Conduct DMG gives every other member
// 3 Energy, once per 3.5s. Entering Maid: Cleaner also creates a Royal Aegis (skill.go).
func (c *char) c4Init() {
	if c.Base.Cons < 4 {
		return
	}
	c.Core.Events.Subscribe(event.OnEnemyDamage, func(args ...any) {
		atk := args[1].(*info.AttackEvent)
		active := c.Core.Player.Active()
		if atk.Info.AttackTag != attacks.AttackTagDirectStellarConduct || atk.Info.ActorIndex != active {
			return
		}
		if c.StatusIsActive(c4ICDKey) || !c.aegisUp() {
			return
		}
		c.AddStatus(c4ICDKey, c4ICD, false)
		for _, char := range c.Core.Player.Chars() {
			if char.Index() != active {
				char.AddEnergy("danica-c4", c4Energy)
			}
		}
	}, "danica-c4")
}

// C6: Anchor present: party Stellar-Conduct Elevation +15% (the Anchor buff writes the StarSConduct
// EffectFactor properties). Royal Guard: the active character's Stellar-Conduct reaction DMG +10% per 1000
// of Danica's ATK (max 40%); its buff writes StarSConduct Delta properties, the reaction DMG bonus bucket of
// Anastasya's Stellar Glimmer bonus, not Elevation. Cleaner: Will to Purge +2.5% CRIT Rate / +25% CRIT DMG
// per 500 ATK (max 10% / 100%). Continuous in Danica's live ATK.
func (c *char) c6Init() {
	if c.Base.Cons < 6 {
		return
	}
	c.Core.Events.Subscribe(event.OnApplyAttack, func(args ...any) {
		atk := args[0].(*info.AttackEvent)
		if atk.Info.AttackTag != attacks.AttackTagDirectStellarConduct || !c.alive() {
			return
		}
		atk.Info.Elevation += c6AnchorElev
	}, "danica-c6")
	for _, char := range c.Core.Player.Chars() {
		char.AddReactBonusMod(character.ReactBonusMod{
			Base: modifier.NewBase("danica-c6-guard", -1),
			Amount: func(ai info.AttackInfo) float64 {
				if ai.AttackTag != attacks.AttackTagDirectStellarConduct || !c.alive() || !c.guard ||
					ai.ActorIndex != c.Core.Player.Active() {
					return 0
				}
				return min(c.TotalAtk()/c6GuardPer*c6GuardStep, c6GuardMax)
			},
		})
	}
	m := make([]float64, attributes.EndStatType)
	c.AddAttackMod(character.AttackMod{
		Base: modifier.NewBase("danica-c6-purge-crit", -1),
		Amount: func(atk *info.AttackEvent, _ info.Target) []float64 {
			if !c.cleaner || atk.Info.Abil != "Will to Purge"+sscText {
				return nil
			}
			n := c.TotalAtk() / c6CritPer
			m[attributes.CR] = min(n*c6CRStep, c6CRMax)
			m[attributes.CD] = min(n*c6CDStep, c6CDMax)
			return m
		},
	})
}
