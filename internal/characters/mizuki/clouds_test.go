package mizuki

import (
	"slices"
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
	"github.com/genshinsim/gcsim/pkg/testhelper"
)

// clouds runs one Skill and returns the frames (from the press) at which its clouds hit, with n A1 extensions. pullOut: the frames at which she
// dashes out of the clouds' range and back.
func clouds(t *testing.T, extensions int, pullOut ...int) []int {
	t.Helper()
	c, _ := core.New(core.Opt{Seed: 1})
	c.Combat.SetPlayer(avatar.New(c, info.Point{}, 1))
	e := enemy.New(c, info.EnemyProfile{Level: 100, Resist: make(map[attributes.Element]float64), Pos: info.Coord{R: 1}})
	c.Combat.AddEnemy(e)
	prof := testhelper.DefaultProfile(keys.YumemizukiMizuki, keys.ApprenticesNotes)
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
	var hits []int
	start := c.F
	c.Events.Subscribe(event.OnEnemyDamage, func(args ...any) {
		if args[1].(*info.AttackEvent).Info.Abil == cloudDmgName {
			hits = append(hits, c.F-start)
		}
	}, "clouds-test")
	if err := c.Player.Exec(action.ActionSkill, keys.YumemizukiMizuki, nil); err != nil {
		t.Fatal(err)
	}
	for f := 1; f <= 15*60; f++ {
		c.F++
		c.Tick()
		if slices.Contains(pullOut, f) {
			if err := c.Player.Exec(action.ActionDash, keys.YumemizukiMizuki, map[string]int{"skip_ticks": 1}); err != nil {
				t.Fatal(err)
			}
		}
		if f == 60 && extensions > 0 || f == 120 && extensions > 1 {
			c.Events.Emit(event.OnSwirlCryo, e, &info.AttackEvent{Info: info.AttackInfo{ActorIndex: idx}})
		}
	}
	return hits
}

// The first cloud launches 0.4s after the press and lands 0.5s later, then one every 0.75s for the driver's 4.8s (+2.5s
// per A1 extension): 7 clouds alone, 14 in a full float.
func TestCloudCount(t *testing.T) {
	for extensions, want := range []int{7, 10, 14} {
		hits := clouds(t, extensions)
		if len(hits) != want {
			t.Errorf("%d extensions: %d clouds at %v, want %d", extensions, len(hits), hits, want)
			continue
		}
		for i, f := range hits {
			if f != cloudFirstHit+cloudTravelTime+i*cloudHitInterval {
				t.Errorf("%d extensions: cloud %d at %df, want %d", extensions, i+1, f, cloudFirstHit+cloudTravelTime+i*cloudHitInterval)
			}
		}
	}
}

// A dash with skip_ticks delays the next launch by one check (15f), and with it every cloud after that.
func TestPullOutDelaysTheClouds(t *testing.T) {
	plain, pulled := clouds(t, 0), clouds(t, 0, 75) // two clouds are out by then
	if len(pulled) != len(plain) {
		t.Fatalf("%d clouds with the dash, %d without", len(pulled), len(plain))
	}
	for i := range plain {
		want := plain[i]
		if i >= 2 {
			want += cloudThinkInterval
		}
		if pulled[i] != want {
			t.Errorf("cloud %d at %df, want %d", i+1, pulled[i], want)
		}
	}
}
