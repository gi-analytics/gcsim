package enemy_test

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
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/modifier"
	"github.com/genshinsim/gcsim/pkg/testhelper"
)

// A direct Stellar hit reads its reaction DMG bonus as it lands, also when its stats were saved as it left. No in-game test of this has been found yet.
func TestStellarHitReadsItsReactionBonusOnLanding(t *testing.T) {
	testhelper.RegisterTestCharacter()
	testhelper.RegisterTestWeapon()
	c, _ := core.New(core.Opt{Seed: 1})
	c.Combat.SetPlayer(avatar.New(c, info.Point{}, 1))
	c.Combat.AddEnemy(enemy.New(c, info.EnemyProfile{Level: 100, Resist: make(map[attributes.Element]float64), Pos: info.Coord{R: 1}}))
	if _, err := c.AddChar(testhelper.DefaultProfile(testhelper.TestCharKey, testhelper.TestWeaponKey)); err != nil {
		t.Fatal(err)
	}
	c.Player.SetActive(0)
	if err := c.Init(); err != nil {
		t.Fatal(err)
	}
	noCrit := make([]float64, attributes.EndStatType)
	noCrit[attributes.CR] = -1
	c.Player.ByIndex(0).AddStatMod(character.StatMod{Base: modifier.NewBase("test-no-crit", -1), Amount: func() []float64 { return noCrit }})
	up := func() bool { return false }
	c.Player.ByIndex(0).AddReactBonusMod(character.ReactBonusMod{
		Base: modifier.NewBase("test-bonus", -1),
		Amount: func(info.AttackInfo) float64 {
			if up() {
				return 1
			}
			return 0
		},
	})
	var dealt float64
	c.Events.Subscribe(event.OnEnemyDamage, func(args ...any) { dealt = args[2].(float64) }, "test-damage")
	hit := func(snapshotDelay int, bonus func(frame int) bool) float64 {
		start := c.F
		up = func() bool { return bonus(c.F - start) }
		c.QueueAttack(info.AttackInfo{
			AttackTag:        attacks.AttackTagDirectStellarConduct,
			ICDTag:           attacks.ICDTagNone,
			ICDGroup:         attacks.ICDGroupDefault,
			Element:          attributes.Cryo,
			Mult:             1,
			IgnoreDefPercent: 1,
		}, combat.NewCircleHitOnTarget(info.Point{}, nil, 5), snapshotDelay, 10)
		for range 20 {
			c.F++
			c.Tick()
		}
		return dealt
	}
	never := hit(0, func(int) bool { return false })
	if never <= 0 {
		t.Fatal("no damage")
	}
	for _, tc := range []struct {
		name     string
		snapshot int
		bonus    func(int) bool
		want     float64
	}{
		{"up as it leaves, gone as it lands", 0, func(f int) bool { return f < 5 }, 1},
		{"starts while it flies", 0, func(f int) bool { return f >= 5 }, 2},
		{"made as it lands", 10, func(f int) bool { return f >= 5 }, 2},
	} {
		if got := hit(tc.snapshot, tc.bonus) / never; math.Abs(got-tc.want) > 1e-6 {
			t.Errorf("%s: %.3f x the hit without a bonus, want %v", tc.name, got, tc.want)
		}
	}
}
