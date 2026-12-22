package reactable_test

import (
	"math"
	"testing"

	"github.com/genshinsim/gcsim/pkg/avatar"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/testhelper"
)

// critRun lands n equal hits at 50% CRIT Rate / 120% CRIT DMG and returns their damage and how many were crits.
func critRun(t *testing.T, average bool, n int) ([]float64, int) {
	t.Helper()
	c, _ := core.New(core.Opt{Seed: 7, CritAverage: average})
	c.Combat.SetPlayer(avatar.New(c, info.Point{}, 1))
	e := enemy.New(c, info.EnemyProfile{Level: 100, Resist: make(map[attributes.Element]float64), Pos: info.Coord{R: 1}})
	c.Combat.AddEnemy(e)
	if _, err := c.AddChar(testhelper.DefaultProfile(testhelper.TestCharKey, testhelper.TestWeaponKey)); err != nil {
		t.Fatal(err)
	}
	c.Player.SetActive(0)
	if err := c.Init(); err != nil {
		t.Fatal(err)
	}
	var dmg []float64
	crits := 0
	c.Events.Subscribe(event.OnEnemyDamage, func(args ...any) {
		dmg = append(dmg, args[2].(float64))
		if args[3].(bool) {
			crits++
		}
	}, "critaverage-test")
	snap := info.Snapshot{CharLvl: 90}
	snap.Stats[attributes.CR] = 0.5
	snap.Stats[attributes.CD] = 1.2
	for range n {
		c.QueueAttackWithSnap(info.AttackInfo{
			AttackTag: attacks.AttackTagElementalArt,
			ICDTag:    attacks.ICDTagNone,
			ICDGroup:  attacks.ICDGroupDefault,
			Element:   attributes.Physical,
			FlatDmg:   1000,
		}, snap, combat.NewCircleHitOnTarget(info.Point{}, nil, 5), 0)
	}
	c.Tick() // damage events are emitted at the end of the frame
	return dmg, crits
}

// crit_average: every hit deals the mean over its roll, and the roll still reaches on-crit effects.
func TestCritAverage(t *testing.T) {
	const n = 400
	rolled, rolledCrits := critRun(t, false, n)
	average, averageCrits := critRun(t, true, n)
	if len(rolled) != n || len(average) != n {
		t.Fatalf("hits: rolled %v, average %v, want %v", len(rolled), len(average), n)
	}
	base := math.Inf(1)
	for _, d := range rolled {
		base = min(base, d)
	}
	want := base * (1 + 0.5*1.2)
	for _, d := range average {
		if math.Abs(d-want) > 1e-6*want {
			t.Fatalf("average hit %v, want %v (non-crit %v)", d, want, base)
		}
	}
	if rolledCrits != averageCrits || averageCrits == 0 || averageCrits == n {
		t.Errorf("crit rolls: rolled %v, average %v; the option must not change them", rolledCrits, averageCrits)
	}
}
