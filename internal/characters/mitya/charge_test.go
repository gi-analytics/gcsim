package mitya

import (
	"math"
	"testing"
)

// Gradient Detonation ends as listed (frames from the input).
func TestGradientScheduleEnds(t *testing.T) {
	cases := []struct {
		name    string
		beacons int
		created []float64
		want    float64
	}{
		{"4 Beacons", 4, nil, 131},
		{"3 Beacons", 3, nil, 115},
		{"1 Beacon", 1, nil, 77.2},
		// C0 CA(5): a Beacon created at 60f, after the first consumption of four, adds one more Charge clip.
		{"4 Beacons + creation at 60f", 4, []float64{60}, 147},
	}
	for _, tc := range cases {
		got := gradientSchedule(tc.beacons, tc.created, beaconCap, nil)
		if math.Abs(got-tc.want) > 1e-9 {
			t.Errorf("%s: end %v, want %v", tc.name, got, tc.want)
		}
	}
}

func TestGradientHitFrames(t *testing.T) {
	// 4 Beacons hit at 58 / 74 / 93 / 119.6f.
	d := startDetonation(4, 0)
	want := []float64{58, 74, 93, 119.6}
	left := 4
	for i, w := range want {
		frame, finish, why := d.next()
		if why != "" || math.Abs(frame-w) > 1e-9 || finish != (i == len(want)-1) {
			t.Fatalf("hit %d: frame %v finish %v (%s), want %v", i, frame, finish, why, w)
		}
		left--
		if !finish {
			d.afterCharge(frame, left, 0)
		}
	}
}
