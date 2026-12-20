package vesna

import (
	"math"
	"testing"
)

// The Burst's Spirit Blade lands 146f after the press: the ability starts at 0.95 of the 100f state, then a 0.3s
// strike delay and a 0.55s flight.
func TestBurstBladeFrame(t *testing.T) {
	if math.Abs(burstBladeFrame-146) > 1e-9 || frame(burstBladeFrame) != 146 {
		t.Fatalf("burst blade at %v, want 146", burstBladeFrame)
	}
}

// Talent level 10 values (Nanoka).
func TestTalentValues(t *testing.T) {
	cases := []struct {
		name string
		got  float64
		want float64
	}{
		{"Lv. 3 Spirit Blade", lv3Blade[9], 0.8064},
		{"Lv. 3 Spirit Blade Final Hit", lv3Final[9], 2.8224},
		{"Burst Spirit Blade", burstBlade[9], 4.7376},
		{"Burst Spirit Blade Stellar Swirl", burstBladeSSw[9], 4.7376},
		{"Wind Pinion", pinion[9], 0.1872},
		{"1-Hit", attack1[9], 0.799},
	}
	for _, tc := range cases {
		if math.Abs(tc.got-tc.want) > 1e-9 {
			t.Errorf("%s: %v, want %v", tc.name, tc.got, tc.want)
		}
	}
}

// Windborne Sword Lv. 3: four blades and the final hit, rounded to frames from the press.
func TestLv3BladeFrames(t *testing.T) {
	want := []int{22, 28, 35, 41}
	for i, at := range lv3BladeHits {
		if frame(at) != want[i] {
			t.Errorf("blade %d at %v, want %v", i, frame(at), want[i])
		}
	}
	if frame(lv3FinalHit) != 60 || frame(transposeLength) != 43 {
		t.Errorf("final %v transpose %v", frame(lv3FinalHit), frame(transposeLength))
	}
}
