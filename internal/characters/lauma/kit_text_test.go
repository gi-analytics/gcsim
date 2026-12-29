package lauma

import (
	"testing"

	_ "github.com/genshinsim/gcsim/internal/weapons/catalyst/apprentice"
	"github.com/genshinsim/gcsim/pkg/avatar"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/modifier"
	"github.com/genshinsim/gcsim/pkg/testhelper"
)

func setup(t *testing.T, cons int) (*core.Core, *char) {
	t.Helper()
	c, _ := core.New(core.Opt{Seed: 1})
	c.Combat.SetPlayer(avatar.New(c, info.Point{}, 1))
	e := enemy.New(c, info.EnemyProfile{Level: 100, Resist: make(map[attributes.Element]float64), Pos: info.Coord{R: 1}})
	c.Combat.AddEnemy(e)
	c.Combat.DefaultTarget = e.Key()
	p := testhelper.DefaultProfile(keys.Lauma, keys.ApprenticesNotes)
	p.Base.Cons = cons
	idx, err := c.AddChar(p)
	if err != nil {
		t.Fatal(err)
	}
	c.Player.SetActive(idx)
	if err := c.Init(); err != nil {
		t.Fatal(err)
	}
	return c, c.Player.ByIndex(idx).Character.(*char)
}

// Game text: 0.04% Skill DMG per point of Elemental Mastery, at most 32%. It follows her current Elemental Mastery.
func TestA4SkillBonus(t *testing.T) {
	_, me := setup(t, 0)
	m := make([]float64, attributes.EndStatType)
	me.AddStatMod(character.StatMod{
		Base:         modifier.NewBase("test-em", -1),
		AffectedStat: attributes.EM,
		Amount:       func() []float64 { return m },
	})
	base := me.Stat(attributes.EM)
	for _, x := range []struct{ em, want float64 }{{400, 0.16}, {800, 0.32}, {1200, 0.32}} {
		m[attributes.EM] = x.em - base
		if got := me.a4SkillBonus(); got < x.want-1e-9 || got > x.want+1e-9 {
			t.Errorf("%v EM: Skill DMG +%v, want +%v", x.em, got, x.want)
		}
	}
}
