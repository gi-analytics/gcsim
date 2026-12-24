package silverdawn

import (
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/modifier"
)

const (
	bequestKey    = "white-crowns-bequest"
	bequestTime   = 6 * 60
	extendTime    = 3 * 60
	extendICD     = 6
	maxExtensions = 8
	energyICD     = 18 * 60
)

type Weapon struct {
	Index       int
	core        *core.Core
	char        *character.CharWrapper
	energy      float64
	extensions  int
	extendReady int
	energyReady int
}

func (w *Weapon) SetIndex(idx int) { w.Index = idx }
func (w *Weapon) Init() error      { return nil }

// White Crown's Bequest: ATK and CRIT DMG of the wielder's Stellar hits for 6s after a Skill or Burst. The wielder's Stellar reactions and Stellar DMG add 3s each, at most
// 8 times per Skill or Burst and once every 0.1s, and restore Energy once every 18s, with or without the Bequest. It works off the field.
func NewWeapon(c *core.Core, char *character.CharWrapper, p info.WeaponProfile) (info.Weapon, error) {
	w := &Weapon{core: c, char: char, energy: 9.5 + 0.5*float64(p.Refine)}
	bonus := 0.28 + 0.12*float64(p.Refine)

	atk := make([]float64, attributes.EndStatType)
	atk[attributes.ATKP] = bonus
	char.AddStatMod(character.StatMod{
		Base:         modifier.NewBase("silverdawn-atk", -1),
		AffectedStat: attributes.ATKP,
		Amount: func() []float64 {
			if !char.StatusIsActive(bequestKey) {
				return nil
			}
			return atk
		},
	})

	cd := make([]float64, attributes.EndStatType)
	cd[attributes.CD] = bonus
	char.AddAttackMod(character.AttackMod{
		Base: modifier.NewBase("silverdawn-stellar-cd", -1),
		Amount: func(atk *info.AttackEvent, _ info.Target) []float64 {
			if !atk.Info.AttackTag.IsStellarDirect() || !char.StatusIsActive(bequestKey) {
				return nil
			}
			return cd
		},
	})

	key := "silverdawn-" + char.Base.Key.String()
	// a Stellar Swirl takes the CRIT DMG in the wielder's own share
	c.Events.Subscribe(event.OnSpecialReactionAttack, func(args ...any) {
		atk := args[1].(*info.AttackEvent)
		if atk.Info.ActorIndex == char.Index() && atk.Info.AttackTag.IsStellar() && char.StatusIsActive(bequestKey) {
			atk.Snapshot.Stats[attributes.CD] += bonus
		}
	}, key)

	start := func(...any) {
		if c.Player.Active() != char.Index() {
			return
		}
		char.AddICD(bequestKey, bequestTime, true)
		w.extensions = 0
		w.extendReady = c.F
	}
	c.Events.Subscribe(event.OnSkill, start, key)
	c.Events.Subscribe(event.OnBurst, start, key)

	onReaction := func(args ...any) {
		if args[1].(*info.AttackEvent).Info.ActorIndex == char.Index() {
			w.stellar()
		}
	}
	c.Events.Subscribe(event.OnStellarConduct, onReaction, key)
	c.Events.Subscribe(event.OnStellarSwirl, onReaction, key)
	c.Events.Subscribe(event.OnEnemyDamage, func(args ...any) {
		atk := args[1].(*info.AttackEvent)
		if atk.Info.ActorIndex == char.Index() && atk.Info.AttackTag.IsStellar() {
			w.stellar()
		}
	}, key)

	return w, nil
}

func (w *Weapon) stellar() {
	if w.core.F >= w.energyReady {
		w.energyReady = w.core.F + energyICD
		w.char.AddEnergy("silverdawn", w.energy)
	}
	if w.core.F < w.extendReady || w.extensions >= maxExtensions || !w.char.StatusIsActive(bequestKey) {
		return
	}
	w.extensions++
	w.extendReady = w.core.F + extendICD
	w.char.ExtendStatus(bequestKey, extendTime)
}
