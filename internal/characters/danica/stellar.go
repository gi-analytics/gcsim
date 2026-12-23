package danica

import (
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/glog"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/modifier"
	"github.com/genshinsim/gcsim/pkg/reactable"
)

const (
	sscText = " (Stellar-Conduct)"

	offFieldWill     = 50
	willICDKey       = "danica-will-icd"
	willICD          = 6 // 0.1s
	coordinatedKey   = "danica-coordinated-cd"
	coordinatedCD    = 90 // 1.5s trigger cooldown
	coordinatedDelay = 6  // 0.1s delayed impact

	a1Key         = "danica-a1"
	a4AtkKey      = "danica-a4-atk"
	a4SpdKey      = "danica-a4-atkspd"
	a4AtkPercent  = 0.2
	a4AtkSpdStack = 0.2
)

func (c *char) radiance() bool { return reactable.StellarConductRadiance(c.Core) }

// Stellar Jubilee: party Superconduct becomes Stellar-Conduct; Base Stellar-Conduct DMG +0.7% per 100
// of Danica's ATK, max 14%.
func (c *char) stellarInit() {
	c.Core.Flags.Custom[reactable.StellarConductEnableKey] = 1
	c.Core.Events.Subscribe(event.OnEnemyHit, func(args ...any) {
		atk := args[1].(*info.AttackEvent)
		if atk.Info.AttackTag != attacks.AttackTagDirectStellarConduct {
			return
		}
		bonus := min(c.TotalAtk()/100*0.007, 0.14)
		if c.Core.Flags.LogDebug {
			c.Core.Log.NewEvent("danica adding stellar base damage", glog.LogCharacterEvent, c.Index()).Write("bonus", bonus)
		}
		atk.Info.BaseDmgBonus += bonus
	}, "danica-stellar-bonus")
}

// Off field with the Anchor present, the active character's Cryo / Electro hits (not reaction damage)
// give 50 Will (0.1s ICD; none in Maid: Cleaner) and call a coordinated Anchor attack (1.5s cooldown,
// lands 0.1s later, Electro 1U).
func (c *char) offFieldInit() {
	c.Core.Events.Subscribe(event.OnEnemyDamage, func(args ...any) {
		if _, ok := args[0].(*enemy.Enemy); !ok {
			return
		}
		atk := args[1].(*info.AttackEvent)
		active := c.Core.Player.Active()
		if !c.alive() || active == c.Index() || atk.Info.ActorIndex != active {
			return
		}
		if atk.Info.Element != attributes.Cryo && atk.Info.Element != attributes.Electro {
			return
		}
		if atk.Info.AttackTag.IsReaction() && !atk.Info.AttackTag.IsDirect() {
			return
		}
		if !c.cleaner && !c.StatusIsActive(willICDKey) {
			c.AddICD(willICDKey, willICD, false)
			c.will = min(willMax, c.will+offFieldWill)
		}
		if c.StatusIsActive(coordinatedKey) {
			return
		}
		c.AddICD(coordinatedKey, coordinatedCD, false)
		ai := info.AttackInfo{
			ActorIndex: c.Index(),
			Abil:       "Storm Anchor Coordinated Attack",
			AttackTag:  attacks.AttackTagElementalArt,
			ICDTag:     attacks.ICDTagNone,
			ICDGroup:   attacks.ICDGroupDefault,
			StrikeType: attacks.StrikeTypeDefault,
			Element:    attributes.Electro,
			Durability: 25,
			Mult:       coordinated[c.TalentLvlSkill()],
		}
		c.Core.Tasks.Add(func() {
			c.Core.QueueAttackLast(ai, combat.NewCircleHitOnTarget(c.Core.Combat.PrimaryTarget(), nil, 3))
		}, coordinatedDelay)
	}, "danica-off-field")
}

// A1 Hymn of Ancient Waves: the Anchor's aura (every 0.3s, 1s debuff) lowers Electro RES 15%; in
// Radiance a further 15% Electro and 30% Cryo.
func (c *char) auraTick(src int) {
	if src != c.anchorSrc || !c.alive() {
		return
	}
	if c.Base.Ascension >= 1 {
		rad := c.radiance()
		for _, t := range c.Core.Combat.Enemies() {
			e, ok := t.(*enemy.Enemy)
			if !ok {
				continue
			}
			e.AddResistMod(info.ResistMod{Base: modifier.NewBaseWithHitlag(a1Key+"-electro", auraDuration), Ele: attributes.Electro, Value: -0.15})
			if rad {
				e.AddResistMod(info.ResistMod{Base: modifier.NewBaseWithHitlag(a1Key+"-electro-radiance", auraDuration), Ele: attributes.Electro, Value: -0.15})
				e.AddResistMod(info.ResistMod{Base: modifier.NewBaseWithHitlag(a1Key+"-cryo-radiance", auraDuration), Ele: attributes.Cryo, Value: -0.30})
			}
		}
	}
	c.Core.Tasks.Add(func() { c.auraTick(src) }, auraInterval)
}

// A4 Time to Clean House: +20% ATK in Royal Guard; each Purge +20% ATK SPD (max 3) until Cleaner ends.
func (c *char) a4Init() {
	if c.Base.Ascension < 4 {
		return
	}
	atk := make([]float64, attributes.EndStatType)
	atk[attributes.ATKP] = a4AtkPercent
	c.AddStatMod(character.StatMod{
		Base:         modifier.NewBase(a4AtkKey, -1),
		AffectedStat: attributes.ATKP,
		Amount: func() []float64 {
			if !c.guard || !c.alive() {
				return nil
			}
			return atk
		},
	})
	spd := make([]float64, attributes.EndStatType)
	c.AddStatMod(character.StatMod{
		Base:         modifier.NewBase(a4SpdKey, -1),
		AffectedStat: attributes.AtkSpd,
		Amount: func() []float64 {
			if !c.cleaner || c.a4Stacks == 0 {
				return nil
			}
			spd[attributes.AtkSpd] = a4AtkSpdStack * float64(c.a4Stacks)
			return spd
		},
	})
}
