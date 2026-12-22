package breezebornerefrain_test

import (
	"math"
	"testing"

	_ "github.com/genshinsim/gcsim/internal/weapons/bow/breezebornerefrain"
	"github.com/genshinsim/gcsim/pkg/avatar"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/testhelper"
)

func init() {
	testhelper.RegisterTestCharacter()
}

// Three Skill hits start the party's Stellar bonus for 12s; hits during it add no stacks, and after it ends three new
// hits are needed.
func TestViperStartsAndEnds(t *testing.T) {
	c, _ := core.New(core.Opt{Seed: 1})
	c.Combat.SetPlayer(avatar.New(c, info.Point{}, 1))
	c.Combat.AddEnemy(enemy.New(c, info.EnemyProfile{Level: 100, Resist: make(map[attributes.Element]float64), Pos: info.Coord{R: 1}}))
	p := testhelper.DefaultProfile(testhelper.TestCharKey, keys.BreezeborneRefrain)
	p.Weapon.Refine = 1
	if _, err := c.AddChar(p); err != nil {
		t.Fatal(err)
	}
	c.Player.SetActive(0)
	if err := c.Init(); err != nil {
		t.Fatal(err)
	}
	char := c.Player.ByIndex(0)
	wait := func(frames int) {
		for range frames {
			c.F++
			c.Tick()
		}
	}
	hit := func() {
		c.QueueAttackWithSnap(info.AttackInfo{
			AttackTag: attacks.AttackTagElementalArt,
			ICDTag:    attacks.ICDTagNone,
			ICDGroup:  attacks.ICDGroupDefault,
			Element:   attributes.Physical,
			FlatDmg:   1000,
		}, info.Snapshot{CharLvl: 90}, combat.NewCircleHitOnTarget(info.Point{}, nil, 5), 0)
		wait(10)
	}
	expect := func(when string, want float64) {
		t.Helper()
		got := char.ReactBonus(info.AttackInfo{AttackTag: attacks.AttackTagDirectStellarConduct})
		if math.Abs(got-want) > 1e-9 {
			t.Errorf("%v: Stellar bonus %v, want %v", when, got, want)
		}
	}
	expect("before any hit", 0)
	hit()
	hit()
	expect("after 2 hits", 0)
	hit()
	expect("after 3 hits", 0.24)
	wait(600)
	hit()
	hit()
	hit()
	expect("hits during the buff, 10.7s in", 0.24)
	wait(120)
	expect("after 12s", 0)
	hit()
	hit()
	expect("2 new hits", 0)
	hit()
	expect("3 new hits", 0.24)
}
