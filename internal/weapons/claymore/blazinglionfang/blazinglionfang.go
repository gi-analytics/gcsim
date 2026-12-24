package blazinglionfang

import (
	"fmt"

	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/modifier"
)

const (
	offFieldTime = 5 * 60
	onFieldTime  = 10 * 60
	hitICD       = 14 * 60
)

type Weapon struct {
	Index int
	core  *core.Core
	char  *character.CharWrapper
	spark bool
	src   int // the last change of the field: a later one makes the running timer void
	ready int
}

func (w *Weapon) SetIndex(idx int) { w.Index = idx }

// Init: a character who starts off the field counts from the start.
func (w *Weapon) Init() error {
	if w.core.Player.Active() != w.char.Index() {
		w.leave()
	}
	return nil
}

// After the wielder has been off the field for 5s they gain Revitalizing Spark (ATK +20 / 25 / 30 / 35 / 40%) until they have been on it for 10s. Leaving the field
// restarts the 5s without taking the Spark away. Coming in with it deals 280 / 350 / 420 / 490 / 560% ATK once every 14s, with the bonus.
func NewWeapon(c *core.Core, char *character.CharWrapper, p info.WeaponProfile) (info.Weapon, error) {
	w := &Weapon{core: c, char: char}
	r := float64(p.Refine)

	m := make([]float64, attributes.EndStatType)
	m[attributes.ATKP] = 0.15 + 0.05*r
	char.AddStatMod(character.StatMod{
		Base:         modifier.NewBase("blazing-lionfang-spark", -1),
		AffectedStat: attributes.ATKP,
		Amount: func() []float64 {
			if !w.spark {
				return nil
			}
			return m
		},
	})

	ai := info.AttackInfo{
		ActorIndex: char.Index(),
		Abil:       "Song of Our Covenant",
		AttackTag:  attacks.AttackTagWeaponSkill,
		ICDTag:     attacks.ICDTagNone,
		ICDGroup:   attacks.ICDGroupDefault,
		StrikeType: attacks.StrikeTypeDefault,
		Element:    attributes.Physical,
		Durability: 100,
		Mult:       2.1 + 0.7*r,
	}
	c.Events.Subscribe(event.OnCharacterSwap, func(args ...any) {
		prev, next := args[0].(int), args[1].(int)
		switch char.Index() {
		case prev:
			w.leave()
		case next:
			if w.spark && c.F >= w.ready {
				w.ready = c.F + hitICD
				c.QueueAttack(ai, combat.NewCircleHitOnTarget(c.Combat.Player(), nil, 5), 0, 1)
			}
			w.after(onFieldTime, func() { w.spark = false })
		}
	}, fmt.Sprintf("blazing-lionfang-%v", char.Base.Key.String()))

	return w, nil
}

func (w *Weapon) leave() { w.after(offFieldTime, func() { w.spark = true }) }

func (w *Weapon) after(delay int, f func()) {
	w.src++
	src := w.src
	w.core.Tasks.Add(func() {
		if src == w.src {
			f()
		}
	}, delay)
}
