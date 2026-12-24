package reactable

import (
	"math"
	"testing"
)

// crit_average: the contributors' shares follow their damage after the crit rolls, so the mean runs over every combination of rolls.
func TestStellarSwirlMeanOverCrits(t *testing.T) {
	c := func(dmg, cr, cd float64) sswContribution {
		return sswContribution{noCrit: dmg, critRate: cr, critMult: 1 + cd}
	}
	for _, tc := range []struct {
		name string
		list []sswContribution
		want float64
	}{
		{"one", []sswContribution{c(100, 0.5, 1)}, 150 * sswContributorMult[0]},
		{"the larger one crits", []sswContribution{c(100, 0.5, 1), c(80, 0, 0)}, 150*sswContributorMult[0] + 80*sswContributorMult[1]},
		// 80 crits to 160 and takes the first share half of the time
		{"the smaller one crits past it", []sswContribution{c(100, 0, 0), c(80, 0.5, 1)}, (160+100)/2*sswContributorMult[0] + (100+80)/2*sswContributorMult[1]},
	} {
		if got := sswMean(tc.list); math.Abs(got-tc.want) > 1e-9 {
			t.Errorf("%s: got %v, want %v", tc.name, got, tc.want)
		}
	}
}
