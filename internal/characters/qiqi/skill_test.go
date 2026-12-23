package qiqi

import (
	"slices"
	"testing"

	_ "github.com/genshinsim/gcsim/internal/weapons/sword/favonius"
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

// The Herald of Frost is a gadget: it heals from its birth 7f after the press and every 5s, and its first hit freezes the
// target, not Qiqi.
func TestHeraldHealsAndFirstHit(t *testing.T) {
	c, _ := core.New(core.Opt{Seed: 1})
	c.Flags.EnableHitlag = true
	c.Combat.EnableHitlag = true
	c.Combat.DefHalt = true
	c.Combat.SetPlayer(avatar.New(c, info.Point{}, 1))
	e := enemy.New(c, info.EnemyProfile{Level: 100, Resist: make(map[attributes.Element]float64), Pos: info.Coord{R: 1}})
	c.Combat.AddEnemy(e)
	c.Combat.DefaultTarget = e.Key()
	idx, err := c.AddChar(testhelper.DefaultProfile(keys.Qiqi, keys.FavoniusSword))
	if err != nil {
		t.Fatal(err)
	}
	c.Player.SetActive(idx)
	if err := c.Init(); err != nil {
		t.Fatal(err)
	}
	var heals []int
	start := c.F
	c.Events.Subscribe(event.OnHeal, func(args ...any) {
		if hi, ok := args[0].(*info.HealInfo); ok && hi.Message == "Herald of Frost (Tick)" {
			heals = append(heals, c.F-start)
		}
	}, "qiqi-test")
	hit := false
	c.Events.Subscribe(event.OnEnemyDamage, func(args ...any) {
		if args[1].(*info.AttackEvent).Info.Abil == "Herald of Frost: Initial Damage" {
			hit = true
		}
	}, "qiqi-test-hit")
	if err := c.Player.Exec(action.ActionSkill, keys.Qiqi, nil); err != nil {
		t.Fatal(err)
	}
	for f := 1; f <= 1000; f++ {
		c.F++
		c.Tick()
		if f <= skillHitmark+2 && c.Player.ByIndex(idx).FramePausedOnHitlag() {
			t.Fatalf("Qiqi frozen by the Herald's hit at %df", f)
		}
	}
	if !hit {
		t.Fatal("the Herald's first hit did not land")
	}
	if want := []int{7, 307, 607, 907}; !slices.Equal(heals, want) {
		t.Errorf("heals at %v, want %v", heals, want)
	}
}
