package vodyanitsa

import (
	"math"
	"slices"

	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/glog"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/modifier"
)

const (
	a1ShredKey = "vodyanitsa-a1-anemo"
	detonation = "Stellar Swirl Detonation"
	c1Key      = "vodyanitsa-c1-atk"
	c2Key      = "vodyanitsa-c2-cd"
	c4Key      = "vodyanitsa-c4-hp"
	c6Key      = "vodyanitsa-c6-dmg"
)

func reactionOnly(atk *info.AttackEvent) bool {
	return atk.Info.AttackTag.IsReaction() && !atk.Info.AttackTag.IsDirect()
}

func waterOrIce(atk *info.AttackEvent) bool {
	return (atk.Info.Element == attributes.Hydro || atk.Info.Element == attributes.Cryo) && !reactionOnly(atk)
}

func (c *char) vortexAlive() bool {
	for _, g := range c.Core.Combat.Gadgets() {
		if g != nil && g.GadgetTyp() == info.GadgetTypStellarVortex {
			return true
		}
	}
	return false
}

// alterMark: a Wandering Vortex is present, or one existed and it is within 5s of the earlier of its detonation and
// the Song's end.
func (c *char) alterMark() bool {
	if c.wandering {
		return true
	}
	if !c.wanderingSeen {
		return false
	}
	return c.Core.F < min(c.lastDetonation, c.songEnd)+alterMarkTail
}

// contributionMark: a Stellar Swirl made during the Song joins (or makes) a Wandering Vortex.
func (c *char) contributionMark() bool {
	return c.alterMark() || (c.Base.Ascension >= 1 && c.song())
}

func (c *char) shredInit() {}

// A1 The Last Djeguako Songstress: during the Song, Radiance from Stellar Swirl lasts 4s longer and a Stellar Vortex
// is a Wandering Vortex. Creating or detonating one lowers enemies' Anemo RES by 35% for 6s.
func (c *char) a1Init() {
	if c.Base.Ascension < 1 {
		return
	}
	c.Core.Events.Subscribe(event.OnStellarSwirl, func(args ...any) {
		// the vortex is created after this event when none exists
		if c.vortexAlive() {
			return
		}
		c.wandering = false
		if c.song() {
			c.wandering = true
			c.wanderingEvent(false)
		}
	}, "vodyanitsa-a1-create")
	c.Core.Events.Subscribe(event.OnStellarVortexDetonate, func(args ...any) {
		if !c.wandering {
			return
		}
		c.wanderingEvent(true)
		c.wandering = false
	}, "vodyanitsa-a1-detonate")
}

func (c *char) convertVortex() {
	if c.wandering || !c.vortexAlive() {
		return
	}
	c.wandering = true
	c.wanderingEvent(false)
}

func (c *char) wanderingEvent(detonate bool) {
	c.wanderingSeen = true
	if detonate {
		c.lastDetonation = c.Core.F
	}
	for _, t := range c.Core.Combat.Enemies() {
		if e, ok := t.(*enemy.Enemy); ok {
			e.AddResistMod(info.ResistMod{Base: modifier.NewBaseWithHitlag(a1ShredKey, a1ShredDur), Ele: attributes.Anemo, Value: -a1AnemoShred})
		}
	}
}

func (c *char) perKilo(step, limit float64) float64 { return a4Flat(c.MaxHP(), step, limit) }

// a4Flat: step per 1000 Max HP above 40000 (linear, no rounding to whole thousands), capped.
func a4Flat(hp, step, limit float64) float64 {
	return min(max(0, (hp-a4MinHP)/1000)*step, limit)
}

// spend uses a Lead Vocal stack for the active character's DMG, a Chorus stack otherwise.
func (c *char) spend(member int) bool {
	if c.Core.F >= c.stacksEnd {
		return false
	}
	if member == c.Core.Player.Active() {
		if c.lead <= 0 {
			return false
		}
		c.lead--
		return true
	}
	if c.chorus <= 0 {
		return false
	}
	c.chorus--
	return true
}

// A4 Dirge of the Fandyr: 25 Lead Vocal / 10 Chorus stacks for 30s from the Skill. Hydro / Cryo NA / CA / Plunge /
// Skill / Burst DMG gets +140 flat per 1000 Max HP above 40000 (max 3500). While the Wandering Vortex mark lasts,
// only Stellar Swirl DMG spends stacks, for +260 per 1000 (max 6500).
func (c *char) a4Init() {
	if c.Base.Ascension < 4 {
		return
	}
	c.Core.Events.Subscribe(event.OnEnemyHit, func(args ...any) {
		atk := args[1].(*info.AttackEvent)
		if c.Core.F >= c.stacksEnd {
			return
		}
		stellar := atk.Info.AttackTag == attacks.AttackTagDirectStellarSwirl
		ordinary := false
		if atk.Info.Element == attributes.Hydro || atk.Info.Element == attributes.Cryo {
			switch atk.Info.AttackTag {
			case attacks.AttackTagNormal, attacks.AttackTagExtra, attacks.AttackTagPlunge,
				attacks.AttackTagElementalArt, attacks.AttackTagElementalArtHold, attacks.AttackTagElementalBurst:
				ordinary = true
			}
		}
		if !stellar && !ordinary {
			return
		}
		mark := c.alterMark()
		if stellar != mark {
			return
		}
		if !c.spend(atk.Info.ActorIndex) {
			return
		}
		flat := c.perKilo(a4FlatStep, a4FlatCap)
		if stellar {
			flat = c.perKilo(a4SSWStep, a4SSWCap)
		}
		atk.Info.FlatDmg += flat
		c.logA4(atk.Info.Abil, flat)
	}, "vodyanitsa-a4")
	c.Core.Events.Subscribe(event.OnStellarSwirl, func(args ...any) { c.sswAttack++ }, "vodyanitsa-a4-swirl")
}

func (c *char) logA4(abil string, flat float64) {
	if c.Core.Flags.LogDebug {
		c.Core.Log.NewEvent("vodyanitsa dirge of the fandyr", glog.LogCharacterEvent, c.Index()).
			Write("abil", abil).
			Write("flat", flat).
			Write("lead", c.lead).
			Write("chorus", c.chorus)
	}
}

// reactionA4 returns the flat of one contribution to a Stellar Swirl / detonation attack. The active contributor's share
// takes it from Lead Vocal and the off-field contributors' shares from Chorus; one attack spends at most one stack of each
// pool, however many off-field members contribute, and a share whose pool is empty gets nothing.
func (c *char) reactionA4(ae *info.AttackEvent) float64 {
	id, kind := c.sswAttack, 0
	if ae.Info.Abil == detonation {
		id, kind = c.Core.F, 1
	}
	if id != c.spentID || kind != c.spentKind {
		c.spentID, c.spentKind = id, kind
		c.spentShares = [2]a4Share{}
	}
	share := &c.spentShares[0]
	if ae.Info.ActorIndex != c.Core.Player.Active() {
		share = &c.spentShares[1]
	}
	if share.decided {
		return share.flat
	}
	share.decided = true
	if c.Core.F >= c.stacksEnd || !c.contributionMark() || !c.spend(ae.Info.ActorIndex) {
		return 0
	}
	share.flat = c.perKilo(a4SSWStep, a4SSWCap)
	c.logA4(ae.Info.Abil, share.flat)
	return share.flat
}

// Stellar Swirl contributions (the reaction and the detonation): A4 flat, C2 CRIT DMG and C6 Elevation.
func (c *char) c6Init() {
	c.Core.Events.Subscribe(event.OnSpecialReactionAttack, func(args ...any) {
		ae := args[1].(*info.AttackEvent)
		if ae.Info.AttackTag != attacks.AttackTagReactionStellarSwirl {
			return
		}
		if c.Base.Ascension >= 4 {
			ae.Info.FlatDmg += c.reactionA4(ae)
		}
		if c.Base.Cons >= 2 && c.Core.F < c.c2End && (c.Base.Cons >= 6 || ae.Info.ActorIndex == c.Core.Player.Active()) && c.contributionMark() {
			ae.Snapshot.Stats[attributes.CD] += c2SSW
		}
		if c.Base.Cons >= 6 && c.song() {
			ae.Info.Elevation += c6Elev
		}
	}, "vodyanitsa-ssw-contribution")
	if c.Base.Cons < 6 {
		return
	}
	// C6: during the Song, party Hydro / Cryo DMG +60% and direct Stellar Swirl DMG Elevated 25%.
	c.Core.Events.Subscribe(event.OnEnemyHit, func(args ...any) {
		atk := args[1].(*info.AttackEvent)
		if c.song() && atk.Info.AttackTag == attacks.AttackTagDirectStellarSwirl {
			atk.Info.Elevation += c6Elev
		}
	}, "vodyanitsa-c6-elevation")
	m := make([]float64, attributes.EndStatType)
	m[attributes.DmgP] = c6Damage
	for _, char := range c.Core.Player.Chars() {
		char.AddAttackMod(character.AttackMod{
			Base: modifier.NewBase(c6Key, -1),
			Amount: func(atk *info.AttackEvent, _ info.Target) []float64 {
				if !c.song() || !waterOrIce(atk) {
					return nil
				}
				return m
			},
		})
	}
}

// C1: each Song heal keeps a 5s handler; from 1.5s after it starts and every 1.5s it gives the party 0.8% of her Max
// HP as ATK (read at each think, and again when her Max HP changes).
func (c *char) c1Alive() bool { return c.Core.F < c.c1End }

func (c *char) c1ThinkNow() {
	c.c1Value = c1Ratio * c.MaxHP()
	c.c1From = min(c.c1From, c.Core.F)
}

func (c *char) c1Heal() {
	if c.c1Alive() {
		c.c1End = c.Core.F + c1Dur
		return
	}
	c.c1Token++
	token := c.c1Token
	c.c1End = c.Core.F + c1Dur
	c.c1From = math.MaxInt
	var tick func()
	tick = func() {
		if token != c.c1Token || !c.c1Alive() {
			return
		}
		c.c1ThinkNow()
		c.Core.Tasks.Add(tick, c1Think)
	}
	c.Core.Tasks.Add(tick, c1Think)
}

func (c *char) c1Init() {
	if c.Base.Cons < 1 {
		return
	}
	m := make([]float64, attributes.EndStatType)
	for _, char := range c.Core.Player.Chars() {
		char.AddStatMod(character.StatMod{
			Base:         modifier.NewBase(c1Key, -1),
			AffectedStat: attributes.ATK,
			Amount: func() []float64 {
				if !c.c1Alive() || c.Core.F < c.c1From {
					return nil
				}
				m[attributes.ATK] = c.c1Value
				return m
			},
		})
	}
}

// C2: each Horn gives the active character (C6: the party) +50% Hydro / Cryo CRIT DMG for 5s, or +60% Stellar Swirl
// CRIT DMG while the Wandering Vortex mark lasts.
func (c *char) c2Init() {
	if c.Base.Cons < 2 {
		return
	}
	water := make([]float64, attributes.EndStatType)
	water[attributes.CD] = c2Water
	ssw := make([]float64, attributes.EndStatType)
	ssw[attributes.CD] = c2SSW
	for _, char := range c.Core.Player.Chars() {
		idx := char.Index()
		char.AddAttackMod(character.AttackMod{
			Base: modifier.NewBase(c2Key, -1),
			Amount: func(atk *info.AttackEvent, _ info.Target) []float64 {
				if c.Core.F >= c.c2End || (c.Base.Cons < 6 && idx != c.Core.Player.Active()) {
					return nil
				}
				isSSW := atk.Info.AttackTag == attacks.AttackTagDirectStellarSwirl
				isWater := waterOrIce(atk)
				if !isSSW && !isWater {
					return nil
				}
				if c.alterMark() {
					if isSSW {
						return ssw
					}
					return nil
				}
				if isWater {
					return water
				}
				return nil
			},
		})
	}
}

// C4: +20% Max HP stacks (6s each, max 3; a fourth drops the oldest).
func (c *char) addC4Stack() {
	alive := c.c4Ends[:0]
	for _, end := range c.c4Ends {
		if c.Core.F < end {
			alive = append(alive, end)
		}
	}
	slices.Sort(alive)
	if len(alive) >= c4Max {
		alive = alive[1:]
	}
	c.c4Ends = append(alive, c.Core.F+c4Dur)
}

func (c *char) c4Init() {
	if c.Base.Cons < 4 {
		return
	}
	m := make([]float64, attributes.EndStatType)
	c.AddStatMod(character.StatMod{
		Base:         modifier.NewBase(c4Key, -1),
		AffectedStat: attributes.HPP,
		Amount: func() []float64 {
			n := 0
			for _, end := range c.c4Ends {
				if c.Core.F < end {
					n++
				}
			}
			if n == 0 {
				return nil
			}
			m[attributes.HPP] = c4HP * float64(n)
			return m
		},
	})
}
