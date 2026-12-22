package anastasya

import (
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/modifier"
)

// Constellation params (Nanoka 7.2.54; the text and params disagree on C2's Honor ratio, 125% vs 1.3, and the
// params are used): C1 [0.15, 60, 3], C2 [0.5, 30, 1.3, 15, 0.05], C4 [0.3], C6 [30, 15, 2, 0.1, 2.5, 0.2].
const (
	c1CryoATK        = 0.15
	c1OtherEM        = 60
	c1ShareBonus     = 3
	c2StellarCD      = 0.5
	c2HonorRatio     = 1.3
	c2Elevation      = 0.05
	c4AccoladesBonus = 0.3
	c6Duration       = 30 * 60
	c6TriggerCD      = 15 * 60
	c6TriumphRatio   = 2.0
	c6LoveElevation  = 0.1
	c6HonorRatio     = 2.5
	c6HonorElevation = 0.2
	c6LoveThink      = 2 * 60
	c6LoveCopy       = 3 * 60
	c6TriumphDelay   = 24 // 0.4s

	c1Key = "anastasya-c1"
	c2Key = "anastasya-c2"
	c6Key = "anastasya-c6"
)

func (c *char) isCryo(i int) bool {
	return c.Core.Player.Chars()[i].Base.Element == attributes.Cryo
}

// C1: Accolades also grant ATK +15% (Cryo) or EM +60 (others); sealed members keep their own grant, and the
// sealed members' grants are divided among the unsealed (the sealed caster's at 300%).
func (c *char) c1Init() {
	if c.Base.Cons < 1 {
		return
	}
	n := len(c.Core.Player.Chars())
	for i, char := range c.Core.Player.Chars() {
		m := make([]float64, attributes.EndStatType)
		char.AddStatMod(character.StatMod{
			Base:         modifier.NewBase(c1Key, -1),
			AffectedStat: attributes.NoStat,
			Amount: func() []float64 {
				m[attributes.ATKP], m[attributes.EM] = 0, 0
				scale := c.accoladesScale()
				if i == c.Index() && c.virtualHit {
					otherCryo := 0
					for _, j := range c.teammates() {
						if c.isCryo(j) {
							otherCryo++
						}
					}
					m[attributes.ATKP] = c1CryoATK * float64(1+otherCryo) * scale
					m[attributes.EM] = c1OtherEM * float64(n-1-otherCryo) * scale
					return m
				}
				if c.Core.F >= c.accoladesEnd {
					return nil
				}
				if c.isCryo(i) {
					m[attributes.ATKP] = c1CryoATK
				} else {
					m[attributes.EM] = c1OtherEM
				}
				if !c.memberSealed(i) {
					sealed, sealedCryo := 0, 0
					for j := range n {
						if c.memberSealed(j) {
							sealed++
							if c.isCryo(j) {
								sealedCryo++
							}
						}
					}
					unsealed := float64(max(1, n-sealed))
					casterSealed := 0.0
					if c.memberSealed(c.Index()) {
						casterSealed = 1
					}
					m[attributes.ATKP] += c1CryoATK * (float64(sealedCryo) + casterSealed*(c1ShareBonus-1)) / unsealed
					m[attributes.EM] += c1OtherEM * float64(sealed-sealedCryo) / unsealed
				}
				m[attributes.ATKP] *= scale
				m[attributes.EM] *= scale
				return m
			},
		})
	}
}

// C2: Love: party Stellar Glimmer CRIT DMG +50% for 30s after Love E. Honor: Normal Attacks, Evernight and Doom deal
// 130% for 15s after Hold E (c2HonorMult). Always: party Stellar Glimmer DMG Elevated by 5%.
func (c *char) c2Init() {
	if c.Base.Cons < 2 {
		return
	}
	m := make([]float64, attributes.EndStatType)
	m[attributes.CD] = c2StellarCD
	for _, char := range c.Core.Player.Chars() {
		char.AddAttackMod(character.AttackMod{
			Base: modifier.NewBase(c2Key, -1),
			Amount: func(atk *info.AttackEvent, _ info.Target) []float64 {
				if c.Core.F >= c.c2End || !atk.Info.AttackTag.IsStellarDirect() {
					return nil
				}
				return m
			},
		})
	}
	c.Core.Events.Subscribe(event.OnEnemyHit, func(args ...any) {
		atk := args[1].(*info.AttackEvent)
		if atk.Info.AttackTag.IsStellarDirect() {
			atk.Info.Elevation += c2Elevation
		}
	}, c2Key+"-elevation")
	c.Core.Events.Subscribe(event.OnSpecialReactionAttack, func(args ...any) {
		atk := args[1].(*info.AttackEvent)
		if !atk.Info.AttackTag.IsStellarReact() {
			return
		}
		atk.Info.Elevation += c2Elevation
		if c.Core.F < c.c2End {
			atk.Snapshot.Stats[attributes.CD] += c2StellarCD
		}
	}, c2Key+"-reaction")
}

// C6 elevations: Honor, Anastasya's Stellar Glimmer DMG +20% for 30s after Hold E; Love, the party's +10% while
// Mercy's handler keeps re-attaching its 3s copy.
func (c *char) c6Init() {
	if c.Base.Cons < 6 {
		return
	}
	elevation := func(ai *info.AttackInfo) float64 {
		e := 0.0
		if c.Core.F < c.c6LoveElevationEnd {
			e += c6LoveElevation
		}
		if ai.ActorIndex == c.Index() && c.Core.F < c.c6ElevationEnd {
			e += c6HonorElevation
		}
		return e
	}
	c.Core.Events.Subscribe(event.OnEnemyHit, func(args ...any) {
		atk := args[1].(*info.AttackEvent)
		if atk.Info.AttackTag.IsStellarDirect() {
			atk.Info.Elevation += elevation(&atk.Info)
		}
	}, c6Key+"-elevation")
	c.Core.Events.Subscribe(event.OnSpecialReactionAttack, func(args ...any) {
		atk := args[1].(*info.AttackEvent)
		if atk.Info.AttackTag.IsStellarReact() {
			atk.Info.Elevation += elevation(&atk.Info)
		}
	}, c6Key+"-reaction")
}

// c6LoveTrigger: Love tap E (once per 15s) arms a Triumph-equivalent ( on the next swap-out within 30s) and the
// party Elevation, and removes Honor's C6 state.
func (c *char) c6LoveTrigger() {
	if c.Base.Cons < 6 || c.Core.F < c.c6TriggerReady {
		return
	}
	c.c6TriggerReady = c.Core.F + c6TriggerCD
	c.c6ReadyEnd, c.c6ElevationEnd = never, never
	c.c6TriumphEnd = c.Core.F + c6Duration
	if c.Core.F >= c.c6LoveHandlerEnd {
		c.c6LoveThinkStart = c.Core.F
	}
	c.c6LoveHandlerEnd = c.Core.F + c6Duration
	lastThink := c.c6LoveThinkStart + (c.c6LoveHandlerEnd-c.c6LoveThinkStart-1)/c6LoveThink*c6LoveThink
	c.c6LoveElevationEnd = lastThink + c6LoveCopy
}

// c6HonorTrigger: Hold E (once per 15s) arms the free Doom stage-3 press and Anastasya's Elevation, and removes
// Love's Mercy.
func (c *char) c6HonorTrigger() {
	if c.Base.Cons < 6 || c.Core.F < c.c6TriggerReady {
		return
	}
	c.c6TriggerReady = c.Core.F + c6TriggerCD
	c.c6ReadyEnd = c.Core.F + c6Duration
	c.c6ElevationEnd = c.Core.F + c6Duration
	c.c6TriumphEnd, c.c6LoveHandlerEnd, c.c6LoveElevationEnd = never, never, never
}

// c6TriumphOnSwapOut: Love C6: a Triumph-equivalent 0.4s after Anastasya leaves the field, at 200% of Triumph.
func (c *char) c6TriumphOnSwapOut() {
	if c.Base.Cons < 6 || c.Core.F >= c.c6TriumphEnd {
		return
	}
	c.c6TriumphEnd = never
	c.Core.Tasks.Add(func() {
		c.stellarHit("Triumph (C6)", triumphSSC[c.TalentLvlBurst()], triumphSSw[c.TalentLvlBurst()], true, c6TriumphRatio, 0)
	}, c6TriumphDelay)
}

// c6Doom: Honor C6's free press, Doom stage 3 at 250% (and C2's ratio) with every party member's Accolades counted
// as Anastasya's for that hit. It frees nobody and Evernight continues. Its timing borrows Doom press 3's.
func (c *char) c6Doom() (action.Info, error) {
	c.c6ReadyEnd = never
	t := doomPresses[2]
	c.Core.Tasks.Add(func() {
		c.virtualHit = true
		c.stellarHit("Doom 3-Hit (C6)", doom3SSC[c.TalentLvlBurst()], doom3SSw[c.TalentLvlBurst()], false, c6HonorRatio*c.c2HonorMult(), 0)
		c.virtualHit = false
	}, t.stage)
	return action.Info{
		Frames:          doomFrames(doomPress{toPress: t.toN1, toN1: t.toN1, toSwap: t.toSwap}),
		AnimationLength: max(t.toN1, t.toSwap),
		CanQueueAfter:   min(t.toN1, t.toSwap),
		State:           action.SkillState,
	}, nil
}
