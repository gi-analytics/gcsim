package wriothesley

import (
	"strings"
	"testing"

	_ "github.com/genshinsim/gcsim/internal/weapons/catalyst/apprentice"
	"github.com/genshinsim/gcsim/pkg/avatar"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/reactable"
	"github.com/genshinsim/gcsim/pkg/testhelper"
)

// The Charged Attack becomes Luster / Rebuke by the HP at the strike (60% or less), not by the HP at the press.
func TestChargedAttackKindIsDecidedAtTheStrike(t *testing.T) {
	for _, r := range []struct {
		press, strike float64
		radiance      bool
		want          string
	}{
		{0.7, 0.55, true, "Luster"},
		{0.55, 0.7, true, "Charge Attack"},
		{0.6, 0.6, true, "Luster"},
		{0.7, 0.55, false, "Rebuke"},
		{0.55, 0.7, false, "Charge Attack"},
		{0.6, 0.6, false, "Rebuke"},
	} {
		c, _ := core.New(core.Opt{Seed: 1})
		c.Combat.SetPlayer(avatar.New(c, info.Point{}, 1))
		e := enemy.New(c, info.EnemyProfile{Level: 100, Resist: make(map[attributes.Element]float64), Pos: info.Coord{R: 1}})
		c.Combat.AddEnemy(e)
		prof := testhelper.DefaultProfile(keys.Wriothesley, keys.ApprenticesNotes)
		prof.Talents = info.TalentProfile{Attack: 10, Skill: 10, Burst: 10}
		idx, err := c.AddChar(prof)
		if err != nil {
			t.Fatal(err)
		}
		c.Player.SetActive(idx)
		if err := c.Init(); err != nil {
			t.Fatal(err)
		}
		w := c.Player.ByIndex(idx).Character.(*char)
		w.revelation = true
		if r.radiance {
			e.AddStatus(reactable.StellarConductRadianceKey, 600, true)
		}
		var got []string
		c.Events.Subscribe(event.OnEnemyDamage, func(args ...any) {
			got = append(got, args[1].(*info.AttackEvent).Info.Abil)
		}, "test-charged-kind")
		w.SetHPByRatio(r.press)
		if err := c.Player.Exec(action.ActionCharge, keys.Wriothesley, nil); err != nil {
			t.Fatal(err)
		}
		for n := range 40 {
			if n == 10 {
				w.SetHPByRatio(r.strike)
			}
			c.F++
			c.Tick()
		}
		if len(got) == 0 || !strings.HasPrefix(got[0], r.want) {
			t.Errorf("%v%% at the press, %v%% at the strike, Radiance %v: %q, want %q", r.press*100, r.strike*100, r.radiance, got, r.want)
		}
	}
}
