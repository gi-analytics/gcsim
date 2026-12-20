package valeriy

import (
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/glog"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/modifier"
	"github.com/genshinsim/gcsim/pkg/reactable"
)

const (
	c1Key    = "valeriy-c1-icd"
	c6Key    = "valeriy-c6-debuff"
	c6DmgKey = "valeriy-c6-dmg"
	c6CrKey  = "valeriy-c6-crit"
)

// directFilter: reaction damage that is not a direct (Stellar / Lunar) hit is excluded.
func reactionOnly(atk *info.AttackEvent) bool {
	return atk.Info.AttackTag.IsReaction() && !atk.Info.AttackTag.IsDirect()
}

// A1 Advance With the Creeping Barrage: while the funnel handler lives, each Electro hit by another active member
// gives 5 Momentum (x1.3 at C4), at most 80 (x1.3) per Burst.
func (c *char) a1Init() {
	if c.Base.Ascension < 1 {
		return
	}
	c.Core.Events.Subscribe(event.OnEnemyDamage, func(args ...any) {
		if _, ok := args[0].(*enemy.Enemy); !ok {
			return
		}
		atk := args[1].(*info.AttackEvent)
		if c.Core.F < c.a1Start || c.Core.F >= c.a1End {
			return
		}
		active := c.Core.Player.Active()
		if atk.Info.ActorIndex == c.Index() || atk.Info.ActorIndex != active || atk.Info.Element != attributes.Electro || reactionOnly(atk) {
			return
		}
		limit := a1Cap * c.efficiency()
		if c.a1Gained >= limit {
			return
		}
		add := min(a1Gain*c.efficiency(), limit-c.a1Gained)
		c.a1Gained += add
		c.gain(add, true)
	}, "valeriy-a1")
}

// Offensive Directive: the active character's Electro NA / CA / Plunge / Skill / Burst DMG (in Radiance:
// Stellar-Conduct, only Electro Stellar-Conduct DMG) uses one stack for flat DMG = Valeriy's ATK x (row + A4 x the
// Momentum consumed by the Mortar that granted the stacks).
func (c *char) directiveInit() {
	c.Core.Events.Subscribe(event.OnEnemyHit, func(args ...any) {
		atk := args[1].(*info.AttackEvent)
		if c.stacks <= 0 || c.Core.F >= c.directiveEnd {
			return
		}
		if atk.Info.Element != attributes.Electro || reactionOnly(atk) || atk.Info.ActorIndex != c.Core.Player.Active() {
			return
		}
		radiance := c.StatusIsActive(reactable.PolestarFieldKey)
		ratio := 0.0
		if radiance {
			if atk.Info.AttackTag != attacks.AttackTagDirectStellarConduct {
				return
			}
			ratio = directiveSSC[c.TalentLvlAttack()]
			if c.Base.Ascension >= 4 {
				ratio += a4SSC * c.directiveConsumed
			}
		} else {
			switch atk.Info.AttackTag {
			case attacks.AttackTagNormal, attacks.AttackTagExtra, attacks.AttackTagPlunge,
				attacks.AttackTagElementalArt, attacks.AttackTagElementalArtHold, attacks.AttackTagElementalBurst:
			default:
				return
			}
			ratio = directiveElectro[c.TalentLvlAttack()]
			if c.Base.Ascension >= 4 {
				ratio += a4Electro * c.directiveConsumed
			}
		}
		c.stacks--
		flat := ratio * c.TotalAtk()
		atk.Info.FlatDmg += flat
		if c.Core.Flags.LogDebug {
			c.Core.Log.NewEvent("valeriy offensive directive", glog.LogCharacterEvent, c.Index()).
				Write("abil", atk.Info.Abil).
				Write("flat", flat).
				Write("stacks_left", c.stacks)
		}
	}, "valeriy-directive")
}

// C1: the Mortar restores 6 Energy + 1.5 per 10 Momentum consumed above 40 (up to 100), once per 15s.
func (c *char) c1(consumed float64) {
	if c.Base.Cons < 1 || c.StatusIsActive(c1Key) {
		return
	}
	c.AddStatus(c1Key, c1ICD, false)
	extra := c1PerTen * (min(max(consumed, momentumMortarMin), momentumMax) - momentumMortarMin) / 10
	c.AddEnergy("valeriy-c1", c1Energy+extra)
}

// C6: Mortar and Thunderburst Shells +100% DMG. A Mortar or targeted shell hit marks the enemy for 7s: the party's
// Electro DMG against it gets +10% CRIT Rate, and Electro Stellar-Conduct DMG also +40% CRIT DMG.
func (c *char) c6Init() {
	if c.Base.Cons < 6 {
		return
	}
	dmg := make([]float64, attributes.EndStatType)
	dmg[attributes.DmgP] = c6Dmg
	c.AddAttackMod(character.AttackMod{
		Base: modifier.NewBase(c6DmgKey, -1),
		Amount: func(atk *info.AttackEvent, _ info.Target) []float64 {
			if atk.Info.Abil != mortarAbil && atk.Info.Abil != shellAbil && atk.Info.Abil != shellAbil+" (random point, expected)" {
				return nil
			}
			return dmg
		},
	})
	cr := make([]float64, attributes.EndStatType)
	cr[attributes.CR] = c6CR
	ssc := make([]float64, attributes.EndStatType)
	ssc[attributes.CR] = c6CR
	ssc[attributes.CD] = c6CD
	for _, char := range c.Core.Player.Chars() {
		char.AddAttackMod(character.AttackMod{
			Base: modifier.NewBase(c6CrKey, -1),
			Amount: func(atk *info.AttackEvent, t info.Target) []float64 {
				if atk.Info.Element != attributes.Electro {
					return nil
				}
				e, ok := t.(*enemy.Enemy)
				if !ok || !e.StatusIsActive(c6Key) {
					return nil
				}
				if atk.Info.AttackTag == attacks.AttackTagDirectStellarConduct {
					return ssc
				}
				return cr
			},
		})
	}
}

func (c *char) c6Debuff(a info.AttackCB) {
	if c.Base.Cons < 6 {
		return
	}
	e, ok := a.Target.(*enemy.Enemy)
	if !ok {
		return
	}
	e.AddStatus(c6Key, c6Dur, true)
}
