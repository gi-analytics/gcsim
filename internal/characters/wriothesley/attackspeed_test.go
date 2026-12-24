package wriothesley

import (
	"testing"

	_ "github.com/genshinsim/gcsim/internal/weapons/catalyst/apprentice"
	"github.com/genshinsim/gcsim/pkg/avatar"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/modifier"
	"github.com/genshinsim/gcsim/pkg/testhelper"
)

// A bonus to Normal Attack SPD also shortens the first attack after another action, not only the ones after an attack:
// 14f to the next one, 13f with +8%.
func TestNormalAttackSpeedAfterADash(t *testing.T) {
	for _, r := range []struct {
		speed float64
		want  int
	}{{0, 14}, {0.08, 13}} {
		c, _ := core.New(core.Opt{Seed: 1})
		c.Combat.SetPlayer(avatar.New(c, info.Point{}, 1))
		idx, err := c.AddChar(testhelper.DefaultProfile(keys.Wriothesley, keys.ApprenticesNotes))
		if err != nil {
			t.Fatal(err)
		}
		c.Player.SetActive(idx)
		if err := c.Init(); err != nil {
			t.Fatal(err)
		}
		bonus := make([]float64, attributes.EndStatType)
		bonus[attributes.AtkSpd] = r.speed
		c.Player.ByIndex(idx).AddStatMod(character.StatMod{
			Base:         modifier.NewBase("test-atkspd", -1),
			AffectedStat: attributes.AtkSpd,
			Amount: func() []float64 {
				if !c.Player.InNormalAttack() {
					return nil
				}
				return bonus
			},
		})
		wait := func(next action.Action) int {
			n := 0
			for ; c.Player.IsAnimationLocked(next) && n < 100; n++ {
				c.F++
				c.Tick()
			}
			return n
		}
		if err := c.Player.Exec(action.ActionDash, keys.Wriothesley, nil); err != nil {
			t.Fatal(err)
		}
		wait(action.ActionAttack)
		for i, want := range []int{r.want, r.want - 1} { // N1 14f, N2 13f, both one less with the bonus
			if err := c.Player.Exec(action.ActionAttack, keys.Wriothesley, nil); err != nil {
				t.Fatal(err)
			}
			if got := wait(action.ActionAttack); got != want {
				t.Errorf("+%v%% SPD, attack %d: %df to the next one, want %d", r.speed*100, i+1, got, want)
			}
		}
	}
}
