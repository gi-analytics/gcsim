package reactable_test

import (
	"testing"

	"github.com/genshinsim/gcsim/pkg/avatar"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/reactable"
	"github.com/genshinsim/gcsim/pkg/testhelper"
)

// The team buff lasts 5s and is re-attached on each 4s grant (it owns the stacks); the enemy's debuff lasts 2s and is
// applied on entering the field, every 1s inside it and on leaving it (it owns Radiance).
func TestPolestarBuffAndRadianceDurations(t *testing.T) {
	c, _ := core.New(core.Opt{Seed: 1})
	c.Combat.SetPlayer(avatar.New(c, info.Point{}, 1))
	e := enemy.New(c, info.EnemyProfile{Level: 100, Resist: make(map[attributes.Element]float64), Pos: info.Coord{R: 1}})
	c.Combat.AddEnemy(e)
	if _, err := c.AddChar(testhelper.DefaultProfile(testhelper.TestCharKey, testhelper.TestWeaponKey)); err != nil {
		t.Fatal(err)
	}
	c.Player.SetActive(0)
	if err := c.Init(); err != nil {
		t.Fatal(err)
	}
	char := c.Player.ByIndex(0)
	tick := func(n int) {
		for range n {
			c.F++
			c.Tick()
		}
	}

	// Field held for 7s: grants at 0s and 4s, so the team buff ends at 9s; Radiance ends at 7s + 2s.
	const field = 7 * 60
	reactable.HoldPolestarField(c, field)
	if !reactable.StellarConductRadiance(c) || !char.StatusIsActive(reactable.PolestarFieldKey) {
		t.Fatal("a new field gives Radiance and the team buff at once")
	}
	radiance, buff := 0, 0
	for f := 1; f <= 12*60; f++ {
		tick(1)
		if reactable.StellarConductRadiance(c) {
			radiance = f
		}
		if char.StatusIsActive(reactable.PolestarFieldKey) {
			buff = f
		}
	}
	if want := field + 120; radiance < want-2 || radiance > want+1 {
		t.Errorf("Radiance ended at %vf, want about %vf (field end + 2s)", radiance, want)
	}
	if want := 9 * 60; buff < want-2 || buff > want+1 {
		t.Errorf("team buff ended at %vf, want about %vf (last grant + 5s)", buff, want)
	}

	// Field ended by its owner right after a grant: Radiance follows the field, not the grant.
	reactable.HoldPolestarField(c, 20*60)
	tick(4*60 + 30)
	reactable.EndPolestarField(c)
	tick(2*60 - 3)
	if !reactable.StellarConductRadiance(c) {
		t.Error("Radiance must last 2s after the field ends")
	}
	tick(6)
	if reactable.StellarConductRadiance(c) {
		t.Error("Radiance must end 2s after the field ends")
	}
	if !char.StatusIsActive(reactable.PolestarFieldKey) {
		t.Error("the team buff runs 5s from the last grant")
	}
}
