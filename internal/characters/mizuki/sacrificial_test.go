package mizuki

import (
	"testing"

	_ "github.com/genshinsim/gcsim/internal/weapons/catalyst/sacrificial"
	"github.com/genshinsim/gcsim/pkg/avatar"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/testhelper"
)

// The cooldown runs before the Skill's own hit lands, so Sacrificial Fragments (80% at R5) can reset it with that hit. The first cloud
// comes at 54f, so 40f after the press only that hit has had the chance.
func TestPressHitCanResetTheSkill(t *testing.T) {
	resets := 0
	for seed := int64(1); seed <= 40; seed++ {
		c, _ := core.New(core.Opt{Seed: seed})
		c.Combat.SetPlayer(avatar.New(c, info.Point{}, 1))
		e := enemy.New(c, info.EnemyProfile{Level: 100, Resist: make(map[attributes.Element]float64), Pos: info.Coord{R: 1}})
		c.Combat.AddEnemy(e)
		prof := testhelper.DefaultProfile(keys.YumemizukiMizuki, keys.SacrificialFragments)
		prof.Talents = info.TalentProfile{Attack: 10, Skill: 10, Burst: 10}
		prof.Weapon.Refine = 5
		idx, err := c.AddChar(prof)
		if err != nil {
			t.Fatal(err)
		}
		c.Player.SetActive(idx)
		if err := c.Init(); err != nil {
			t.Fatal(err)
		}
		c.Combat.DefaultTarget = e.Key()
		if err := c.Player.Exec(action.ActionSkill, keys.YumemizukiMizuki, nil); err != nil {
			t.Fatal(err)
		}
		for range 40 {
			c.F++
			c.Tick()
		}
		if c.Player.ByIndex(idx).Cooldown(action.ActionSkill) == 0 {
			resets++
		}
	}
	if resets < 24 || resets > 39 {
		t.Errorf("the press hit reset the Skill in %d of 40 runs, want about 32", resets)
	}
}
