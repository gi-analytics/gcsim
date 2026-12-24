package mitya

import (
	"math"
	"slices"
	"testing"

	"github.com/genshinsim/gcsim/pkg/avatar"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/testhelper"
)

func init() { testhelper.RegisterTestWeapon() }

// Gradient Detonation as listed (frames from the input).
func TestGradientSchedule(t *testing.T) {
	cases := []struct {
		name    string
		beacons int
		created []float64
		hits    []float64
		end     float64
	}{
		{"4 Beacons", 4, nil, []float64{58, 74, 93, 119.6}, 131},
		{"3 Beacons", 3, nil, []float64{58, 77, 103.6}, 115},
		{"1 Beacon", 1, nil, []float64{65.8}, 77.2},
		// C0 CA(5): a Beacon created at 60f, after the first consumption of four, adds one more Charge clip.
		{"4 Beacons + one at 60f", 4, []float64{60}, []float64{58, 74, 90, 109, 135.6}, 147},
		// The Burst's second and third Beacon join before the wind-up asks whether there is only one.
		{"1 Beacon + two in the wind-up", 1, []float64{21, 30}, []float64{58, 77, 103.6}, 115},
		// Made after that: the single Beacon already went to the Special, whose Finish consumes one.
		{"1 Beacon + one at 41f", 1, []float64{41}, []float64{65.8}, 77.2},
		// Made between a hit and the next clip: that clip is the one for three Beacons.
		{"3 Beacons + one at 60f", 3, []float64{60}, []float64{58, 74, 93, 119.6}, 131},
	}
	for _, tc := range cases {
		hits, end := gradientSchedule(tc.beacons, tc.created, beaconCap, nil)
		near := func(a, b float64) bool { return math.Abs(a-b) < 1e-9 }
		if !slices.EqualFunc(hits, tc.hits, near) || !near(end, tc.end) {
			t.Errorf("%s: hits %v end %v, want %v end %v", tc.name, hits, end, tc.hits, tc.end)
		}
	}
}

// field: a Mitya on his own with his Overloaded Core up, and a function that runs frames.
func field(t *testing.T) (*core.Core, *char, func(int)) {
	t.Helper()
	c, _ := core.New(core.Opt{Seed: 1})
	c.Combat.SetPlayer(avatar.New(c, info.Point{}, 1))
	e := enemy.New(c, info.EnemyProfile{Level: 100, Resist: make(map[attributes.Element]float64), Pos: info.Coord{R: 1}})
	c.Combat.AddEnemy(e)
	c.Combat.DefaultTarget = e.Key()
	idx, err := c.AddChar(testhelper.DefaultProfile(keys.Mitya, testhelper.TestWeaponKey))
	if err != nil {
		t.Fatal(err)
	}
	c.Player.SetActive(idx)
	if err := c.Init(); err != nil {
		t.Fatal(err)
	}
	m := c.Player.ByIndex(idx).Character.(*char)
	run := func(frames int) {
		for range frames {
			c.F++
			c.Tick()
		}
	}
	run(1)
	m.steady = false
	m.holdCore(c.F + coreDuration)
	return c, m, run
}

// Straight out of the Burst: the Charged Attack opens 7f before the Burst strikes, waits for its first Beacon, starts the
// wind-up one frame after it, and consumes all three Beacons.
func TestBurstIntoGradientDetonation(t *testing.T) {
	c, m, run := field(t)
	var hits []int
	press := 0
	c.Events.Subscribe(event.OnEnemyHit, func(args ...any) {
		if args[1].(*info.AttackEvent).Info.Abil == "Gradient Detonation"+stellarConductText {
			hits = append(hits, c.F-press)
		}
	}, "mitya-burst-test")
	if _, err := m.Burst(nil); err != nil {
		t.Fatal(err)
	}
	run(burstFrames[action.ActionCharge])
	if m.count() != 0 {
		t.Fatalf("%d Beacons when the Charged Attack opens, want 0", m.count())
	}
	press = c.F
	if _, err := m.ChargeAttack(nil); err != nil {
		t.Fatal(err)
	}
	run(120)
	// 58 / 77 / 103.6f of the graph, started 8f after the press and without its first 12f; each earlier hit (2f) and the first one (2f) hold him.
	if len(hits) != 3 || hits[0] < 54 || hits[0] > 57 {
		t.Errorf("consumptions at %v, want 3 from 54f", hits)
	}
	if m.count() != 0 {
		t.Errorf("%d Beacons left, want 0", m.count())
	}
}

// From neutral the hold decides at 9f: a Beacon made by then opens Gradient Detonation, a later one does not, and one that
// is gone by then does not count.
func TestHoldCheck(t *testing.T) {
	for _, tc := range []struct {
		name  string
		set   func(c *core.Core, m *char)
		lead  int
		ready bool
	}{
		{"no Beacon", func(*core.Core, *char) {}, 0, false},
		{"held", func(_ *core.Core, m *char) { m.createBeacon() }, 0, true},
		{"made at 8f", func(c *core.Core, m *char) { m.burstMade = []int{c.F + 8} }, 0, true},
		{"made at 9f", func(c *core.Core, m *char) { m.burstMade = []int{c.F + 9} }, 0, false},
		{"gone at 9f", func(c *core.Core, m *char) { m.createBeacon(); m.holdBeacons(c.F + 9) }, 0, false},
		{"after the Burst", func(_ *core.Core, m *char) { m.createBeacon(); m.AddStatus(noOpeningKey, 60, true) }, 12, true},
		{"after the Burst, made at 5f", func(c *core.Core, m *char) {
			m.burstMade = []int{c.F + 5}
			m.AddStatus(noOpeningKey, 60, true)
		}, 6, true},
	} {
		c, m, _ := field(t)
		tc.set(c, m)
		if lead, ready := m.gradientOpening(); ready != tc.ready || ready && lead != tc.lead {
			t.Errorf("%s: skipped %d ready %v, want %d %v", tc.name, lead, ready, tc.lead, tc.ready)
		}
	}
}

// A step of the Beacon timer on the frame of a hit counts before the hit, so that a reaction of the hit refills the timer after the step.
func TestTimerStepBeforeTheHit(t *testing.T) {
	for _, tc := range []struct {
		name  string
		hit   int
		press func(m *char) error
	}{
		{"Normal", attackHitmarks[0], func(m *char) error { _, err := m.Attack(nil); return err }},
		{"Charged", chargeHitmark, func(m *char) error { _, err := m.ChargeAttack(nil); return err }},
		{"Burst", burstCast + burstGadgetDelay, func(m *char) error { _, err := m.Burst(nil); return err }},
	} {
		c, m, run := field(t)
		left := -1
		c.Events.Subscribe(event.OnEnemyHit, func(args ...any) {
			if left < 0 {
				left = m.stepsLeft
			}
		}, "mitya-order-test")
		if err := tc.press(m); err != nil {
			t.Fatal(err)
		}
		run(tc.hit - beaconTickFrames)
		c.Events.Emit(event.OnStellarConduct, c.Combat.PrimaryTarget(), &info.AttackEvent{})
		run(beaconTickFrames)
		if left != overloadedWindow-1 {
			t.Errorf("%s: %d steps left at the hit, want %d", tc.name, left, overloadedWindow-1)
		}
	}
}

// A summon's hit whose timer runs out on the frame of one of his hits lands behind it.
func TestHitBeforeSummons(t *testing.T) {
	for _, tc := range []struct {
		name  string
		hit   int
		press func(m *char) error
	}{
		{"Normal", attackHitmarks[0], func(m *char) error { _, err := m.Attack(nil); return err }},
		{"Charged", chargeHitmark, func(m *char) error { _, err := m.ChargeAttack(nil); return err }},
		{"Burst", burstCast + burstGadgetDelay, func(m *char) error { _, err := m.Burst(nil); return err }},
	} {
		c, m, run := field(t)
		var landed []string
		c.Events.Subscribe(event.OnEnemyHit, func(args ...any) {
			landed = append(landed, args[1].(*info.AttackEvent).Info.Abil)
		}, "mitya-summon-test")
		c.Tasks.Add(func() {
			ai := info.AttackInfo{ActorIndex: m.Index(), Abil: "summon", Element: attributes.Physical, Mult: 1}
			c.QueueAttackLast(ai, combat.NewCircleHitOnTarget(c.Combat.Player(), nil, 5))
		}, tc.hit)
		if err := tc.press(m); err != nil {
			t.Fatal(err)
		}
		run(tc.hit)
		if len(landed) != 2 || landed[1] != "summon" {
			t.Errorf("%s: hits landed as %v, want his and then the summon's", tc.name, landed)
		}
	}
}
