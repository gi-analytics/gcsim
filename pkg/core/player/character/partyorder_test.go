package character_test

import (
	"fmt"
	"slices"
	"testing"

	"github.com/genshinsim/gcsim/pkg/avatar"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/enemy"
	_ "github.com/genshinsim/gcsim/pkg/simulation"
	"github.com/genshinsim/gcsim/pkg/testhelper"
)

// observer is a party member with no party buffs of its own; it holds the test weapon.
const observer = keys.Xiangling

func init() {
	testhelper.RegisterTestCharacter()
	testhelper.RegisterTestWeapon()
}

// observerMods builds a two-member party, holder (test character wearing the item) and observer, in the given order,
// initialises it, and returns the observer's modifier keys. ok is false when the item cannot be built.
func observerMods(t *testing.T, holder info.CharacterProfile, holderFirst bool) (mods []string, ok bool) {
	defer func() {
		if r := recover(); r != nil {
			ok = false
		}
	}()
	c, _ := core.New(core.Opt{Seed: 1})
	c.Combat.SetPlayer(avatar.New(c, info.Point{}, 1))
	c.Combat.AddEnemy(enemy.New(c, info.EnemyProfile{Level: 100, Resist: make(map[attributes.Element]float64), Pos: info.Coord{R: 1}}))
	obs := testhelper.DefaultProfile(observer, testhelper.TestWeaponKey)
	order := []info.CharacterProfile{obs, holder}
	if holderFirst {
		order = []info.CharacterProfile{holder, obs}
	}
	for _, p := range order {
		if _, err := c.AddChar(p); err != nil {
			return nil, false
		}
	}
	holderIdx := 1
	if holderFirst {
		holderIdx = 0
	}
	c.Player.SetActive(holderIdx)
	if err := c.Init(); err != nil {
		return nil, false
	}
	o, _ := c.Player.ByKey(observer)
	mods = o.ModKeys()
	slices.Sort(mods)
	return mods, true
}

// A weapon or set that buffs the party must reach members added after its wielder too: in NewWeapon / NewSet the
// later members are not in Player.Chars() yet (Breezeborne Refrain and Fractured Halo missed them).
func checkPartyOrder(t *testing.T, name string, holder info.CharacterProfile) bool {
	before, ok1 := observerMods(t, holder, false)
	after, ok2 := observerMods(t, holder, true)
	if !ok1 || !ok2 {
		return false
	}
	if !slices.Equal(before, after) {
		t.Errorf("%v: party member's mods depend on slot order: observer before wielder %v, after wielder %v", name, before, after)
	}
	return true
}

func TestPartyBuffsIgnoreSlotOrder(t *testing.T) {
	checked := 0
	for _, w := range keys.WeaponValues() {
		if w == testhelper.TestWeaponKey {
			continue
		}
		p := testhelper.DefaultProfile(testhelper.TestCharKey, w)
		p.Weapon.Refine = 1
		if checkPartyOrder(t, fmt.Sprintf("weapon %v", w), p) {
			checked++
		}
	}
	for _, s := range keys.SetValues() {
		p := testhelper.DefaultProfile(testhelper.TestCharKey, testhelper.TestWeaponKey)
		p.Sets[s] = 4
		p.SetParams[s] = make(map[string]int)
		if checkPartyOrder(t, fmt.Sprintf("set %v", s), p) {
			checked++
		}
	}
	if checked < 100 {
		t.Errorf("only %v weapons/sets could be built", checked)
	}
	t.Logf("checked %v weapons/sets", checked)
}
