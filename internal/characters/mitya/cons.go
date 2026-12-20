package mitya

import (
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/modifier"
)

const (
	c1Key        = "mitya-c1-cd"
	c2EMKey      = "mitya-c2-em"
	c2ResKey     = "mitya-c2-res"
	c6Key        = "mitya-c6-elevation"
	c1CD         = 0.4
	c1Energy     = 10
	c1EnergyICD  = 8 * 60
	c2Res        = 0.2
	c2SteadyEM   = 123
	c2Overloaded = 234
	c4Every      = 5
	c4Mult       = 3
	c6Chance     = 0.34
	c6Elevation  = 0.2
	c6CoreMult   = 1.15
)

// C1 (cap 5 and the Skill's Beacon are in beaconCap / castCore): while the Core is up, the active character gains
// 40% CRIT DMG.
func (c *char) c1Init() {
	if c.Base.Cons < 1 {
		return
	}
	for _, char := range c.Core.Player.Chars() {
		m := make([]float64, attributes.EndStatType)
		m[attributes.CD] = c1CD
		char.AddStatMod(character.StatMod{
			Base:         modifier.NewBase(c1Key, -1),
			AffectedStat: attributes.CD,
			Amount: func() []float64 {
				if !c.coreUp() || c.Core.Player.Active() != char.Index() {
					return nil
				}
				return m
			},
		})
	}
}

// C1: 10 Energy when a Beacon is created, once every 8s.
func (c *char) c1Energy() {
	if c.Base.Cons < 1 || c.StatusIsActive(c1EnergyICDKey) {
		return
	}
	c.AddStatus(c1EnergyICDKey, c1EnergyICD, false)
	c.AddEnergy("mitya-c1", c1Energy)
}

// C2: while the Core is up, Steady gives the party 123 Elemental Mastery and Overloaded gives the active character
// 234; opponents in the Polestar Field (held by the Beacons) lose 20% Cryo and Electro RES.
func (c *char) c2Init() {
	if c.Base.Cons < 2 {
		return
	}
	for _, char := range c.Core.Player.Chars() {
		m := make([]float64, attributes.EndStatType)
		char.AddStatMod(character.StatMod{
			Base:         modifier.NewBase(c2EMKey, -1),
			AffectedStat: attributes.EM,
			Amount: func() []float64 {
				if !c.coreUp() {
					return nil
				}
				if c.steady {
					m[attributes.EM] = c2SteadyEM
					return m
				}
				if c.Core.Player.Active() != char.Index() {
					return nil
				}
				m[attributes.EM] = c2Overloaded
				return m
			},
		})
	}
	c.Core.Events.Subscribe(event.OnEnemyHit, func(args ...any) {
		e, ok := args[0].(*enemy.Enemy)
		if !ok {
			return
		}
		atk := args[1].(*info.AttackEvent)
		if atk.Info.Element != attributes.Cryo && atk.Info.Element != attributes.Electro {
			return
		}
		if !c.coreUp() || c.Core.F >= c.beaconEnd {
			return
		}
		e.AddResistMod(info.ResistMod{Base: modifier.NewBase(c2ResKey+"-"+atk.Info.Element.String(), 1), Ele: atk.Info.Element, Value: -c2Res})
	}, c2ResKey)
}

// C4: every 5 Beacons consumed, the Core deals 300% of his Elemental Mastery as Stellar-Conduct DMG.
func (c *char) c4() {
	if c.Base.Cons < 4 {
		return
	}
	for c.consumed >= c4Every {
		c.consumed -= c4Every
		ai := info.AttackInfo{
			ActorIndex:       c.Index(),
			Abil:             "The Isotopes Born of Decay (C4)" + stellarConductText,
			AttackTag:        attacks.AttackTagDirectStellarConduct,
			ICDTag:           attacks.ICDTagNone,
			ICDGroup:         attacks.ICDGroupDefault,
			StrikeType:       attacks.StrikeTypeDefault,
			Element:          attributes.Electro,
			Durability:       0,
			UseEM:            true,
			Mult:             c4Mult,
			IgnoreDefPercent: 1,
			IsDeployable:     true,
		}
		c.Core.QueueAttack(ai, combat.NewCircleHitOnTarget(c.Core.Combat.PrimaryTarget(), nil, partnerHitRadius), 0, 0)
	}
}

// C6: Stellar-Conduct DMG of the party is Elevated by 20%.
func (c *char) c6Init() {
	if c.Base.Cons < 6 {
		return
	}
	c.Core.Events.Subscribe(event.OnEnemyHit, func(args ...any) {
		atk := args[1].(*info.AttackEvent)
		if atk.Info.AttackTag == attacks.AttackTagDirectStellarConduct {
			atk.Info.Elevation += c6Elevation
		}
	}, c6Key)
}

// C6: Steady State Core hits deal 115% of their original DMG.
func (c *char) c6CoreMult() float64 {
	if c.Base.Cons >= 6 && c.steady {
		return c6CoreMult
	}
	return 1
}

// c6State: each Beacon consumed with the Core runs a refund check. While Overloaded it rolls 34% to create a Beacon;
// a success when unlocked sets the next Charge clip (+2 from a prior count of at most 2, else -2) and locks; the next
// consumption clears it. `prev` is the Beacon count after the last consumption.
type c6State struct {
	locked bool
	finger int
	prev   int
}

func (s *c6State) clip() int {
	if !s.locked {
		return 0
	}
	return gdC6Clip[s.finger]
}

func (s *c6State) clipIf(on bool) int {
	if !on {
		return 0
	}
	return s.clip()
}

func (s *c6State) bookkeep(overloaded, created bool, before, limit int) {
	lockedPrev := s.locked
	if overloaded && created && !lockedPrev {
		if s.prev <= 2 {
			s.finger = s.prev + 2
		} else {
			s.finger = s.prev - 2
		}
		s.locked = true
	}
	if lockedPrev {
		s.finger = 0
		s.locked = false
	}
	if created {
		s.prev = min(limit, before+1)
	} else {
		s.prev = before
	}
}

// c6Consume runs the check for one consumption with `before` Beacons held; true when the roll created a Beacon.
func (c *char) c6Consume(overloaded bool, before int) bool {
	if c.Base.Cons < 6 {
		return false
	}
	created := overloaded && c.Core.Rand.Float64() < c6Chance
	c.c6.bookkeep(overloaded, created, before, c.beaconCap())
	return created
}
