package mizuki

import (
	"github.com/genshinsim/gcsim/pkg/core/action"
)

// Dash during Dreamdrifter: with skip_ticks she leaves the clouds' range and comes back, so the next cloud waits for a later check (away and back
// costs one check, 15 frames). Without the parameter the clouds keep their rhythm.
func (c *char) Dash(p map[string]int) (action.Info, error) {
	if c.StatusIsActive(dreamDrifterStateKey) {
		c.cloudSkipTicks = p["skip_ticks"]
	}
	return c.Character.Dash(p)
}
