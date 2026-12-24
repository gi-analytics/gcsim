package cyno

import (
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/modifier"
	"github.com/genshinsim/gcsim/pkg/reactable"
)

const (
	stellarConductText = " (Stellar-Conduct)"

	// The Skill puts him into the state at 0.85 of its cast clip (25.55f) for 6s: it ends 385f after the press. Before that he
	// only has its Elemental Mastery.
	revStateStart = 26
	revStateEnd   = 385
)

func (c *char) isStellarRadiance() bool {
	if !c.revelation {
		return false
	}
	return reactable.StellarConductRadiance(c.Core)
}

// If Cyno unleashes the Elemental Skill Secret Rite: Chasmic Soulfarer while
// not in the Pactsworn Pathclearer state, he will enter Pactsworn Pathclearer
// for 6s.
func (c *char) revelationOnSkill() {
	if !c.revelation {
		return
	}

	if c.StatusIsActive(burstKey) {
		return
	}

	c.AddStatMod(character.StatMod{
		Base:         modifier.NewBaseWithHitlag(burstKey, revStateEnd),
		AffectedStat: attributes.EM,
		Amount: func() []float64 {
			return c.burstEM
		},
	})
	c.burstSrc = c.Core.F

	// cannot extend the duration of Pactsworn when the state is granted by the
	// revelation passive
	c.burstExtension = 2
	c.a1OnSkillRevelation()

	c.c1RevelationOnPactsworn(revStateEnd, revStateStart)
	c.c2RevelationOnPactsworn()
}
