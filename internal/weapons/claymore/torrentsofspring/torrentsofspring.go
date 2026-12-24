package torrentsofspring

import (
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/modifier"
)

const (
	measureKey  = "attendants-measure"
	measureTime = 15 * 60
)

type Weapon struct {
	Index    int
	enhanced bool
}

func (w *Weapon) SetIndex(idx int) { w.Index = idx }
func (w *Weapon) Init() error      { return nil }

// The wielder's Electro hits start or refresh Attendant's Measure (15s): the character on the field deals more Stellar-Conduct DMG. A Stellar-Conduct reaction or hit of the
// wielder during it doubles that and adds ATK until it ends. It works off the field.
func NewWeapon(c *core.Core, char *character.CharWrapper, p info.WeaponProfile) (info.Weapon, error) {
	w := &Weapon{}
	atkBonus := 0.12 + 0.04*float64(p.Refine)
	stellarBonus := 0.15 + 0.05*float64(p.Refine)

	m := make([]float64, attributes.EndStatType)
	char.AddStatMod(character.StatMod{
		Base:         modifier.NewBase("torrents-of-spring-atk", -1),
		AffectedStat: attributes.ATKP,
		Amount: func() []float64 {
			m[attributes.ATKP] = atkBonus
			if w.enhanced && char.StatusIsActive(measureKey) {
				m[attributes.ATKP] += atkBonus
			}
			return m
		},
	})

	key := "torrents-of-spring-" + char.Base.Key.String()
	// members after the wielder are not in the party yet when the weapon is made
	c.Events.Subscribe(event.OnInitialize, func(...any) {
		for _, ch := range c.Player.Chars() {
			ch.AddReactBonusMod(character.ReactBonusMod{
				Base: modifier.NewBase(key, -1),
				Amount: func(ai info.AttackInfo) float64 {
					if ai.AttackTag != attacks.AttackTagDirectStellarConduct || c.Player.Active() != ch.Index() || !char.StatusIsActive(measureKey) {
						return 0
					}
					if w.enhanced {
						return 2 * stellarBonus
					}
					return stellarBonus
				},
			})
		}
	}, key)

	enhance := func() {
		if char.StatusIsActive(measureKey) {
			w.enhanced = true
		}
	}
	c.Events.Subscribe(event.OnStellarConduct, func(args ...any) {
		if args[1].(*info.AttackEvent).Info.ActorIndex == char.Index() {
			enhance()
		}
	}, key)
	c.Events.Subscribe(event.OnEnemyDamage, func(args ...any) {
		atk := args[1].(*info.AttackEvent)
		if atk.Info.ActorIndex != char.Index() {
			return
		}
		if atk.Info.Element == attributes.Electro {
			if !char.StatusIsActive(measureKey) {
				w.enhanced = false
			}
			char.AddICD(measureKey, measureTime, true)
		}
		if atk.Info.AttackTag == attacks.AttackTagDirectStellarConduct {
			enhance()
		}
	}, key)

	return w, nil
}
