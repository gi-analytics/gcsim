package xingqiu

import (
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/modifier"
)

// When a Rain Sword is shattered or when its duration expires, it regenerates the current character's HP based on 6% of Xingqiu's Max HP.
// The swords (3, C1: 4) run out together, so this heals once. TODO: shattered swords
func (c *char) a1(src int) {
	if c.Base.Ascension < 1 {
		return
	}
	swords := 3.0
	if c.Base.Cons >= 1 {
		swords++
	}
	c.orbitalSrc = src
	c.QueueCharTask(func() {
		if c.orbitalSrc != src {
			return
		}
		c.Core.Player.Heal(info.HealInfo{
			Caller:  c.Index(),
			Target:  c.Core.Player.Active(),
			Message: "Hydropathic",
			Src:     0.06 * swords * c.MaxHP(),
			Bonus:   c.Stat(attributes.Heal),
		})
	}, c.StatusDuration(orbitalKey))
}

// Xingqiu gains a 20% Hydro DMG Bonus.
func (c *char) a4() {
	if c.Base.Ascension < 4 {
		return
	}
	m := make([]float64, attributes.EndStatType)
	m[attributes.HydroP] = 0.2
	c.AddStatMod(character.StatMod{
		Base:         modifier.NewBase("xingqiu-a4", -1),
		AffectedStat: attributes.HydroP,
		Amount: func() []float64 {
			return m
		},
	})
}
