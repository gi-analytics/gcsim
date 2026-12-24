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

// The Herald of Frost is a gadget: it heals from its birth 7f after the press and every 5s. The cast hit is Qiqi's own attack, so it freezes her too (0.05s + 0.06s).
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
	frozen, lastActive := 0, 0
	for f := 1; f <= 1000; f++ {
		c.F++
		c.Tick()
		if c.Player.ByIndex(idx).StatusIsActive(skillActiveKey) {
			lastActive = f
		}
		if f <= skillHitmark+20 && c.Player.ByIndex(idx).FramePausedOnHitlag() {
			frozen++
		}
	}
	if frozen < 6 || frozen > 7 {
		t.Errorf("Qiqi frozen for %df by her cast hit, want 7f", frozen)
	}
	if lastActive != 969 { // the gadget dies 969.2f after the press
		t.Errorf("the Herald counts until %df, want 969f", lastActive)
	}
	if !hit {
		t.Fatal("the Herald's first hit did not land")
	}
	if want := []int{7, 307, 607, 907}; !slices.Equal(heals, want) {
		t.Errorf("heals at %v, want %v", heals, want)
	}
}
