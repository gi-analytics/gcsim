package sandrone

import (
	"testing"

	"github.com/genshinsim/gcsim/pkg/avatar"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/gcs/validation"
	"github.com/genshinsim/gcsim/pkg/testhelper"
)

// charge[hold=255]: held 12f past the third beam's gain (243f). The next action opens exactly then, and the sweep at 251f still comes.
func TestHoldLetsGoAfterThatManyFrames(t *testing.T) {
	for _, tc := range []struct {
		params          map[string]int
		open, lastSweep int
	}{{map[string]int{"beams": 3}, 243, 233}, {map[string]int{"hold": 255}, 255, 251}} {
		c, _ := core.New(core.Opt{Seed: 1})
		c.Combat.SetPlayer(avatar.New(c, info.Point{}, 1))
		e := enemy.New(c, info.EnemyProfile{Level: 100, Resist: make(map[attributes.Element]float64), Pos: info.Coord{R: 1}})
		c.Combat.AddEnemy(e)
		c.Combat.DefaultTarget = e.Key()
		idx, err := c.AddChar(testhelper.DefaultProfile(keys.Sandrone, testhelper.TestWeaponKey))
		if err != nil {
			t.Fatal(err)
		}
		c.Player.SetActive(idx)
		if err := c.Init(); err != nil {
			t.Fatal(err)
		}
		start, open, sweep := c.F, -1, -1
		c.Events.Subscribe(event.OnEnemyDamage, func(args ...any) {
			if args[1].(*info.AttackEvent).Info.Abil == "Sweeping Fire" {
				sweep = c.F - start
			}
		}, "hold-test")
		if err := c.Player.Exec(action.ActionCharge, keys.Sandrone, tc.params); err != nil {
			t.Fatal(err)
		}
		for range 300 {
			c.F++
			c.Tick()
			if open < 0 && c.Player.ReadyCheck(action.ActionSkill, keys.Sandrone, nil) == nil {
				open = c.F - start
			}
		}
		if open != tc.open || sweep != tc.lastSweep {
			t.Errorf("%v: next action from %df, last sweep at %df; want %df and %df", tc.params, open, sweep, tc.open, tc.lastSweep)
		}
	}
	// A config may use it: an option missing in config.yml is refused before the action runs.
	for _, key := range []string{"beams", "frames", "hold", "n0"} {
		if err := validation.ValidateCharParamKeys(keys.Sandrone, action.ActionCharge, []string{key}); err != nil {
			t.Error(err)
		}
	}
	if _, err := (&char{}).ChargeAttack(map[string]int{"hold": 100, "beams": 1}); err == nil {
		t.Error("hold and beams together must be refused")
	}
}

// A three-beam Charged Attack into the Skill: Decoding Power becomes 100 at the press, so one Overdrive shot leaves (3f), the second Prism Shot is the enhanced one
// and the 70 points are taken from 100. With the Skill later than 0.25s the same happens without the shot.
func TestSkillAtTheReleaseFillsDecodingPower(t *testing.T) {
	for wait, left := range map[int]int{0: 300, 5: 300, 40: 275} { // 40f after the release one decay step (2.5) came between
		c, _ := core.New(core.Opt{Seed: 1})
		c.Combat.SetPlayer(avatar.New(c, info.Point{}, 1))
		e := enemy.New(c, info.EnemyProfile{Level: 100, Resist: make(map[attributes.Element]float64), Pos: info.Coord{R: 1}})
		c.Combat.AddEnemy(e)
		c.Combat.DefaultTarget = e.Key()
		idx, err := c.AddChar(testhelper.DefaultProfile(keys.Sandrone, testhelper.TestWeaponKey))
		if err != nil {
			t.Fatal(err)
		}
		c.Player.SetActive(idx)
		if err := c.Init(); err != nil {
			t.Fatal(err)
		}
		me := c.Player.ByIndex(idx).Character.(*char)
		shots, pressed := []int{}, -1
		c.Events.Subscribe(event.OnEnemyDamage, func(args ...any) {
			if args[1].(*info.AttackEvent).Info.Abil == "Power Overdrive" {
				shots = append(shots, c.F-pressed)
			}
		}, "fill-test")
		if err := c.Player.Exec(action.ActionCharge, keys.Sandrone, map[string]int{"beams": 3}); err != nil {
			t.Fatal(err)
		}
		open := -1
		for range 400 {
			c.F++
			c.Tick()
			if open < 0 && c.Player.ReadyCheck(action.ActionSkill, keys.Sandrone, nil) == nil {
				open = c.F
			}
			if open > 0 && pressed < 0 && c.F == open+wait {
				pressed = c.F
				if err := c.Player.Exec(action.ActionSkill, keys.Sandrone, nil); err != nil {
					t.Fatal(err)
				}
				if me.decode != left {
					t.Errorf("Skill %df after the release: %.1f Decoding Power left, want %.1f", wait, float64(me.decode)/10, float64(left)/10)
				}
			}
		}
		if want := wait == 0; (len(shots) == 1 && shots[0] == overdriveTravel) != want || (!want && len(shots) > 0) {
			t.Errorf("Skill %df after the release: Overdrive shots at %v, want one at 3f: %v", wait, shots, want)
		}
	}
}

// The Decoding Power driver keeps its own 0.5s clock from the start of the fight: steps on frames 30, 60, 90, ... wherever a Charged Attack
// ended. A Charged Attack counts the steps that still come during its wind-up.
func TestDecodingPowerDecaysOnItsOwnClock(t *testing.T) {
	setup := func() (*core.Core, *char) {
		c, _ := core.New(core.Opt{Seed: 1})
		c.Combat.SetPlayer(avatar.New(c, info.Point{}, 1))
		e := enemy.New(c, info.EnemyProfile{Level: 100, Resist: make(map[attributes.Element]float64), Pos: info.Coord{R: 1}})
		c.Combat.AddEnemy(e)
		c.Combat.DefaultTarget = e.Key()
		idx, err := c.AddChar(testhelper.DefaultProfile(keys.Sandrone, testhelper.TestWeaponKey))
		if err != nil {
			t.Fatal(err)
		}
		c.Player.SetActive(idx)
		if err := c.Init(); err != nil {
			t.Fatal(err)
		}
		return c, c.Player.ByIndex(idx).Character.(*char)
	}
	run := func(c *core.Core, until int) {
		for c.F < until {
			c.F++
			c.Tick()
		}
	}

	c, me := setup()
	run(c, 10)
	me.decode = 900
	for _, w := range []struct{ frame, decode int }{{29, 900}, {30, 875}, {59, 875}, {60, 850}, {90, 825}} {
		if run(c, w.frame); me.decode != w.decode {
			t.Errorf("frame %d: %.1f Decoding Power, want %.1f", w.frame, float64(me.decode)/10, float64(w.decode)/10)
		}
	}

	// 3 beams need 21.2 or less when ExtraAttack starts: 23.0 is fine when a step still comes in the wind-up
	need := maxDecode - decodeNeededForBeams[3]
	for press, ok := range map[int]bool{60 - chargeWindup + 1: true, 30: false} {
		c, me := setup()
		run(c, press)
		me.decode = need + 18
		if err := c.Player.Exec(action.ActionCharge, keys.Sandrone, map[string]int{"beams": 3}); (err == nil) != ok {
			t.Errorf("3 beams pressed on frame %d with %.1f: %v", press, float64(need+18)/10, err)
		}
	}
}
