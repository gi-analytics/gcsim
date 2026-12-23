package sandrone

import (
	"testing"

	_ "github.com/genshinsim/gcsim/internal/characters/rosaria"
	_ "github.com/genshinsim/gcsim/internal/weapons/spear/deathmatch"
	"github.com/genshinsim/gcsim/pkg/avatar"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/testhelper"
)

func init() { testhelper.RegisterTestWeapon() }

// C1: the party's Stellar bonus starts with the Charged Attack, is renewed every 1.5s while it lasts and holds for 2s each
// time, so a teammate who comes on right after the release still has it.
func TestC1BonusOutlastsTheChargedAttack(t *testing.T) {
	c, _ := core.New(core.Opt{Seed: 1})
	c.Combat.SetPlayer(avatar.New(c, info.Point{}, 1))
	e := enemy.New(c, info.EnemyProfile{Level: 100, Resist: make(map[attributes.Element]float64), Pos: info.Coord{R: 1}})
	c.Combat.AddEnemy(e)
	c.Combat.DefaultTarget = e.Key()
	prof := testhelper.DefaultProfile(keys.Sandrone, testhelper.TestWeaponKey)
	prof.Base.Cons = 1
	idx, err := c.AddChar(prof)
	if err != nil {
		t.Fatal(err)
	}
	mate, err := c.AddChar(testhelper.DefaultProfile(keys.Rosaria, keys.Deathmatch))
	if err != nil {
		t.Fatal(err)
	}
	c.Player.SetActive(idx)
	if err := c.Init(); err != nil {
		t.Fatal(err)
	}
	var tag attacks.AttackTag
	for tag = 0; !tag.IsStellar(); tag++ {
	}
	bonus := func() bool {
		return c.Player.ByIndex(mate).ReactBonus(info.AttackInfo{AttackTag: tag}) > 0.29
	}
	start, first, last, swapped := c.F, -1, -1, -1
	if err := c.Player.Exec(action.ActionCharge, keys.Sandrone, map[string]int{"beams": 1}); err != nil {
		t.Fatal(err)
	}
	for f := 1; f <= 600; f++ {
		c.F++
		c.Tick()
		if bonus() {
			if first < 0 {
				first = c.F - start
			}
			last = c.F - start
		}
		if swapped < 0 && c.Player.ReadyCheck(action.ActionSwap, keys.Rosaria, nil) == nil {
			if err := c.Player.Exec(action.ActionSwap, keys.Rosaria, nil); err != nil {
				t.Fatal(err)
			}
			swapped = c.F - start
		}
	}
	if swapped < chargeWindup+c1BuffInterval || swapped >= chargeWindup+2*c1BuffInterval {
		t.Fatalf("the one-beam Charged Attack left the field at %df; the test needs one renewal before it", swapped)
	}
	if first != chargeWindup || last != chargeWindup+c1BuffInterval+c1BuffDur-1 {
		t.Errorf("bonus from %df to %df, want %df to %df", first, last, chargeWindup, chargeWindup+c1BuffInterval+c1BuffDur-1)
	}
}
