package escoffier

import (
	"slices"
	"testing"

	_ "github.com/genshinsim/gcsim/internal/weapons/spear/blacktassel"
	"github.com/genshinsim/gcsim/pkg/avatar"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/testhelper"
)

// firstParfait runs one Skill and returns the frame of the first Frosty Parfait. With alsoAt > 0 another hit is planned one frame before it
// for that frame; order says what happened on it.
func firstParfait(t *testing.T, alsoAt int) (int, []string) {
	t.Helper()
	c, _ := core.New(core.Opt{Seed: 1})
	c.Combat.SetPlayer(avatar.New(c, info.Point{}, 1))
	e := enemy.New(c, info.EnemyProfile{Level: 100, Resist: make(map[attributes.Element]float64), Pos: info.Coord{R: 1}})
	c.Combat.AddEnemy(e)
	prof := testhelper.DefaultProfile(keys.Escoffier, keys.BlackTassel)
	prof.Talents = info.TalentProfile{Attack: 10, Skill: 10, Burst: 10}
	idx, err := c.AddChar(prof)
	if err != nil {
		t.Fatal(err)
	}
	c.Player.SetActive(idx)
	if err := c.Init(); err != nil {
		t.Fatal(err)
	}
	c.Combat.DefaultTarget = e.Key()
	first, start := 0, c.F
	var order []string
	c.Events.Subscribe(event.OnEnemyDamage, func(args ...any) {
		if args[1].(*info.AttackEvent).Info.Abil == "Frosty Parfait" && first == 0 {
			first = c.F - start
			order = append(order, "parfait")
		}
	}, "parfait-test")
	if err := c.Player.Exec(action.ActionSkill, keys.Escoffier, nil); err != nil {
		t.Fatal(err)
	}
	for f := 1; f <= 10*60 && first == 0; f++ {
		c.F++
		c.Tick()
		if alsoAt > 0 && f == alsoAt-1 {
			c.Tasks.Add(func() { order = append(order, "other hit") }, 1)
		}
	}
	return first, order
}

// A character's hit on the frame a Frosty Parfait lands goes first, also when it was planned after the Mek threw it.
func TestParfaitLandsAfterOtherHits(t *testing.T) {
	at, _ := firstParfait(t, 0)
	if at == 0 {
		t.Fatal("no Frosty Parfait")
	}
	again, order := firstParfait(t, at)
	if again != at || !slices.Equal(order, []string{"other hit", "parfait"}) {
		t.Errorf("parfait at %df (alone %df), order %v", again, at, order)
	}
}
