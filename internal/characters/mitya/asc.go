package mitya

import (
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/modifier"
)

const (
	stellarConductText = " (Stellar-Conduct)"
	jubileeKey         = "mitya-stellar-jubilee"
	a1Key              = "mitya-a1-em"
	a4Key              = "mitya-a4-cr"
	jubileePerEM       = 0.00028
	jubileeCap         = 0.14
	a1EMPerBeacon      = 30
	a4CRPerStack       = 0.05
)

// Stellar Jubilee: Base Stellar-Conduct DMG of every party member +0.028% per point of Mitya's Elemental Mastery,
// up to 14%.
func (c *char) jubileeInit() {
	c.Core.Events.Subscribe(event.OnEnemyHit, func(args ...any) {
		atk := args[1].(*info.AttackEvent)
		if atk.Info.AttackTag != attacks.AttackTagDirectStellarConduct {
			return
		}
		atk.Info.BaseDmgBonus += min(c.Stat(attributes.EM)*jubileePerEM, jubileeCap)
	}, jubileeKey)
}

// A1, Steady State: party members gain 30 Elemental Mastery per Beacon Mitya has. (The Overloaded half, a 6s Beacon
// charge, is in beaconChargeInit.)
func (c *char) a1Init() {
	if c.Base.Ascension < 1 {
		return
	}
	for _, char := range c.Core.Player.Chars() {
		m := make([]float64, attributes.EndStatType)
		char.AddStatMod(character.StatMod{
			Base:         modifier.NewBase(a1Key, -1),
			AffectedStat: attributes.EM,
			Amount: func() []float64 {
				n := c.count()
				if !c.coreUp() || !c.steady || n == 0 {
					return nil
				}
				m[attributes.EM] = float64(n * a1EMPerBeacon)
				return m
			},
		})
	}
}

// A4: CRIT Rate +5% for 15s after creating a Beacon, up to 4 stacks (each creation refreshes them all). Beacon
// lifetime 10s is in Init.
func (c *char) a4Init() {
	if c.Base.Ascension < 4 {
		return
	}
	m := make([]float64, attributes.EndStatType)
	c.AddStatMod(character.StatMod{
		Base:         modifier.NewBase(a4Key, -1),
		AffectedStat: attributes.CR,
		Amount: func() []float64 {
			if c.Core.F >= c.critUntil || c.critStacks == 0 {
				return nil
			}
			m[attributes.CR] = float64(c.critStacks) * a4CRPerStack
			return m
		},
	})
}
