package blazinglionfang

import (
	"slices"
	"testing"

	_ "github.com/genshinsim/gcsim/internal/characters/beidou"
	_ "github.com/genshinsim/gcsim/internal/characters/xiangling"
	_ "github.com/genshinsim/gcsim/internal/weapons/spear/deathmatch"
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

// Off the field from the start: the ATK comes after 5s and stays until the wielder has been on the field for 10s. Coming in with it hits one frame later, once every 14s.
func TestSparkAndSwapIn(t *testing.T) {
	c, _ := core.New(core.Opt{Seed: 1})
	c.Combat.SetPlayer(avatar.New(c, info.Point{}, 1))
	e := enemy.New(c, info.EnemyProfile{Level: 100, Resist: make(map[attributes.Element]float64), Pos: info.Coord{R: 1}})
	c.Combat.AddEnemy(e)
	c.Combat.DefaultTarget = e.Key()
	other, err := c.AddChar(testhelper.DefaultProfile(keys.Xiangling, keys.Deathmatch))
	if err != nil {
		t.Fatal(err)
	}
	p := testhelper.DefaultProfile(keys.Beidou, keys.BlazingLionfang)
	p.Weapon.Refine = 5
	me, err := c.AddChar(p)
	if err != nil {
		t.Fatal(err)
	}
	c.Player.SetActive(other)
	if err := c.Init(); err != nil {
		t.Fatal(err)
	}
	atk := func() float64 { return c.Player.ByIndex(me).Stat(attributes.ATKP) }
	base := atk()
	var hits, came []int
	c.Events.Subscribe(event.OnEnemyDamage, func(args ...any) {
		if args[1].(*info.AttackEvent).Info.Abil == "Song of Our Covenant" {
			hits = append(hits, c.F)
		}
	}, "lionfang-test")
	c.Events.Subscribe(event.OnCharacterSwap, func(args ...any) {
		if args[1].(int) == me {
			came = append(came, c.F)
		}
	}, "lionfang-test-swap")
	run := func(frames int) {
		for range frames {
			c.F++
			c.Tick()
		}
	}
	swap := func(k keys.Char) {
		if err := c.Player.Exec(action.ActionSwap, k, nil); err != nil {
			t.Fatal(err)
		}
	}
	run(offFieldTime - 1)
	if atk() != base {
		t.Error("Spark before 5s off the field")
	}
	run(1)
	if d := atk() - base; d < 0.399 || d > 0.401 {
		t.Errorf("ATK bonus %v at refinement 5, want 0.4", d)
	}
	swap(keys.Beidou)
	run(120)
	swap(keys.Xiangling)
	run(120)
	swap(keys.Beidou) // 4s later: the ATK is still there, the hit is not ready
	run(300)
	if atk() == base {
		t.Error("the Spark ended although the wielder was on the field for less than 10s at a time")
	}
	run(330)
	if atk() != base {
		t.Error("Spark still on after 10s on the field")
	}
	swap(keys.Xiangling)
	run(360)
	swap(keys.Beidou)
	run(60)
	if len(came) != 3 {
		t.Fatalf("Beidou came in %d times", len(came))
	}
	if want := []int{came[0] + 1, came[2] + 1}; !slices.Equal(hits, want) {
		t.Errorf("hits at %v, want %v", hits, want)
	}
}
