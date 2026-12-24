package enemy_test

import (
	"reflect"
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

type ecApp struct {
	frame, owner int
	ele          attributes.Element
	dur          info.Durability
}

type ecHit struct {
	frame, owner int
	dealt        bool
}

// ecHits lands the applications on one enemy and returns every Electro-Charged instance until the frame
func ecHits(t *testing.T, apps []ecApp, until int) []ecHit {
	t.Helper()
	testhelper.RegisterTestCharacter()
	testhelper.RegisterTestWeapon()
	c, _ := core.New(core.Opt{Seed: 1})
	c.Combat.SetPlayer(avatar.New(c, info.Point{}, 1))
	c.Combat.AddEnemy(enemy.New(c, info.EnemyProfile{Level: 100, Resist: make(map[attributes.Element]float64), Pos: info.Coord{R: 1}}))
	for range 4 {
		if _, err := c.AddChar(testhelper.DefaultProfile(testhelper.TestCharKey, testhelper.TestWeaponKey)); err != nil {
			t.Fatal(err)
		}
	}
	c.Player.SetActive(0)
	if err := c.Init(); err != nil {
		t.Fatal(err)
	}
	var hits []ecHit
	c.Events.Subscribe(event.OnEnemyDamage, func(args ...any) {
		if atk := args[1].(*info.AttackEvent); atk.Info.AttackTag == attacks.AttackTagECDamage {
			hits = append(hits, ecHit{c.F, atk.Info.ActorIndex, args[2].(float64) > 0})
		}
	}, "test-ec")
	for _, a := range apps {
		c.QueueAttackEvent(&info.AttackEvent{
			Info: info.AttackInfo{
				ActorIndex: a.owner,
				ICDTag:     attacks.ICDTagNone,
				ICDGroup:   attacks.ICDGroupDefault,
				Element:    a.ele,
				Durability: a.dur,
			},
			Pattern: combat.NewCircleHitOnTarget(info.Point{}, nil, 5),
		}, a.frame)
	}
	for c.F < until {
		c.F++
		c.Tick()
	}
	return hits
}

func TestElectroCharged(t *testing.T) {
	const hydro, electro, geo = attributes.Hydro, attributes.Electro, attributes.Geo
	for _, tc := range []struct {
		name  string
		apps  []ecApp
		until int
		want  []ecHit
	}{
		{
			"one instance per 0.5s, whoever owns it",
			[]ecApp{{0, 0, hydro, 50}, {10, 1, electro, 25}, {28, 3, geo, 25}, {29, 2, electro, 25}},
			100, []ecHit{{20, 1, true}, {39, 2, false}, {99, 2, true}},
		},
		{
			"another owner after 0.5s",
			[]ecApp{{0, 0, hydro, 50}, {10, 1, electro, 25}, {45, 3, geo, 25}, {46, 2, electro, 25}},
			60, []ecHit{{20, 1, true}, {56, 2, true}},
		},
		{
			"an instance turned to 0 uses up both auras",
			[]ecApp{{0, 1, electro, 25}, {290, 0, hydro, 25}, {307, 2, electro, 25}, {330, 2, electro, 25}},
			500, []ecHit{{300, 0, true}, {317, 2, false}},
		},
		{
			"two full instances use up the Hydro",
			[]ecApp{{0, 1, electro, 25}, {10, 0, hydro, 25}, {30, 2, electro, 25}, {90, 2, electro, 25}},
			300, []ecHit{{20, 0, true}, {80, 2, true}},
		},
		{
			"the last tick comes as the Electro runs out",
			[]ecApp{{0, 1, electro, 25}, {230, 0, hydro, 25}},
			400, []ecHit{{240, 0, true}, {285, 0, true}},
		},
		{
			"not within 0.5s of the one before",
			[]ecApp{{0, 1, electro, 25}, {255, 0, hydro, 25}},
			400, []ecHit{{265, 0, true}},
		},
		{
			"not when another reaction takes the Electro",
			[]ecApp{{0, 1, electro, 25}, {230, 0, hydro, 25}, {275, 3, geo, 25}},
			400, []ecHit{{240, 0, true}},
		},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if got := ecHits(t, tc.apps, tc.until); !reflect.DeepEqual(got, tc.want) {
				t.Errorf("got %v, want %v", got, tc.want)
			}
		})
	}
}
