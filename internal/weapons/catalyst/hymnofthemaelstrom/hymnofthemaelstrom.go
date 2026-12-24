package hymnofthemaelstrom

import (
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/modifier"
)

const (
	stackTime    = 10 * 60
	maxStacks    = 3
	reactionTime = 5 * 60
	reactionMult = 1.75
	hpFrom       = 40000
)

type Weapon struct {
	Index       int
	core        *core.Core
	ends        []int // the frame every stack ends on, oldest first
	strongUntil int
}

func (w *Weapon) SetIndex(idx int) { w.Index = idx }
func (w *Weapon) Init() error      { return nil }

// Every heal of the wielder adds a stack (10s, at most 3): Max HP for the wielder, and ATK for the character on the field by the wielder's Max HP above 40,000. For 5s after a
// Frozen or Stellar Swirl reaction of anyone in the party both are 75% higher. It works off the field.
func NewWeapon(c *core.Core, char *character.CharWrapper, p info.WeaponProfile) (info.Weapon, error) {
	w := &Weapon{core: c}
	r := float64(p.Refine)
	hpBonus := 0.03 + 0.01*r
	atkPer1000 := 0.003 + 0.001*r
	atkMax := 0.06 + 0.02*r

	heal := make([]float64, attributes.EndStatType)
	heal[attributes.Heal] = hpBonus
	char.AddStatMod(character.StatMod{
		Base:         modifier.NewBase("hymn-of-the-maelstrom-heal", -1),
		AffectedStat: attributes.Heal,
		Amount:       func() []float64 { return heal },
	})

	hp := make([]float64, attributes.EndStatType)
	char.AddStatMod(character.StatMod{
		Base:         modifier.NewBase("hymn-of-the-maelstrom-hp", -1),
		AffectedStat: attributes.HPP,
		Amount: func() []float64 {
			s := w.stacks()
			if s == 0 {
				return nil
			}
			hp[attributes.HPP] = hpBonus * s
			return hp
		},
	})

	key := "hymn-of-the-maelstrom-" + char.Base.Key.String()
	// members after the wielder are not in the party yet when the weapon is made
	c.Events.Subscribe(event.OnInitialize, func(...any) {
		for _, ch := range c.Player.Chars() {
			atk := make([]float64, attributes.EndStatType)
			ch.AddStatMod(character.StatMod{
				Base:         modifier.NewBase(key, -1),
				AffectedStat: attributes.ATKP,
				Amount: func() []float64 {
					if c.Player.Active() != ch.Index() {
						return nil
					}
					s := w.stacks()
					if s == 0 {
						return nil
					}
					atk[attributes.ATKP] = min(max(char.MaxHP()-hpFrom, 0)/1000*atkPer1000, atkMax) * s
					return atk
				},
			})
		}
	}, key)

	c.Events.Subscribe(event.OnHeal, func(args ...any) {
		if args[0].(*info.HealInfo).Caller != char.Index() {
			return
		}
		w.drop()
		if len(w.ends) >= maxStacks {
			w.ends = w.ends[1:]
		}
		w.ends = append(w.ends, c.F+stackTime)
	}, key)
	strong := func(...any) { w.strongUntil = c.F + reactionTime }
	c.Events.Subscribe(event.OnFrozen, strong, key)
	c.Events.Subscribe(event.OnStellarSwirl, strong, key)

	return w, nil
}

func (w *Weapon) drop() {
	for len(w.ends) > 0 && w.ends[0] <= w.core.F {
		w.ends = w.ends[1:]
	}
}

// stacks counts the stacks, higher after a reaction.
func (w *Weapon) stacks() float64 {
	w.drop()
	n := float64(len(w.ends))
	if w.core.F < w.strongUntil {
		n *= reactionMult
	}
	return n
}
