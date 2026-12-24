package anastasya

import (
	"testing"

	"github.com/genshinsim/gcsim/pkg/avatar"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/testhelper"
)

func init() { testhelper.RegisterTestWeapon() }

// Her Blessing of Honor sprint opens after 14 frames; only the measured N3 and N5 cancels into N1 are shorter.
func TestDashLengths(t *testing.T) {
	for _, tc := range []struct {
		name               string
		blessed            bool
		after              action.Action
		n                  int
		attack, skill, out int
	}{
		{"outside Blessing", false, action.ActionAttack, 3, 22, 22, 22},
		{"after N3", true, action.ActionAttack, 3, honorN3Dash, 14, 14},
		{"after N5", true, action.ActionAttack, 5, honorN5Dash, 14, 14},
		{"after N4", true, action.ActionAttack, 4, 14, 14, 14},
		{"after Doom", true, action.ActionSkill, 3, 14, 14, 14},
	} {
		c, _ := core.New(core.Opt{Seed: 1})
		c.Combat.SetPlayer(avatar.New(c, info.Point{}, 1))
		idx, err := c.AddChar(testhelper.DefaultProfile(keys.Anastasya, testhelper.TestWeaponKey))
		if err != nil {
			t.Fatal(err)
		}
		c.Player.SetActive(idx)
		if err := c.Init(); err != nil {
			t.Fatal(err)
		}
		a := c.Player.ByIndex(idx).Character.(*char)
		if tc.blessed {
			a.blessingEnd = c.F + 600
		}
		a.lastHonorN = tc.n
		c.Player.LastAction.Char = idx
		c.Player.LastAction.Type = tc.after
		ai, err := a.Dash(nil)
		if err != nil {
			t.Fatal(err)
		}
		got := [3]int{ai.Frames(action.ActionAttack), ai.Frames(action.ActionSkill), ai.Frames(action.ActionSwap)}
		if want := [3]int{tc.attack, tc.skill, tc.out}; got != want {
			t.Errorf("%s: N1 / E / swap after %v frames, want %v", tc.name, got, want)
		}
	}
}
