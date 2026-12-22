package vodyanitsa

import (
	"testing"

	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/modifier"
)

// One Stellar Swirl attack spends at most one Lead Vocal (the active contributor) and one Chorus (all off-field
// contributors together); a share whose pool is empty gets nothing.
func TestDirgeOneStackPerPool(t *testing.T) {
	c, v := setup(t, 0)
	hp := make([]float64, attributes.EndStatType)
	hp[attributes.HP] = 40000 // above the 40000 Max HP where the flat starts
	v.AddStatMod(character.StatMod{Base: modifier.NewBase("test-hp", -1), AffectedStat: attributes.HP, Amount: func() []float64 { return hp }})
	v.songEnd = c.F + 600 // a Stellar Swirl made during the Song joins (or makes) a Wandering Vortex
	v.stacksEnd = c.F + 600
	v.lead, v.chorus = 5, 1
	flat := v.perKilo(a4SSWStep, a4SSWCap)
	if flat <= 0 {
		t.Fatalf("no flat bonus at %v Max HP", v.MaxHP())
	}
	share := func(member int, abil string) float64 {
		return v.reactionA4(&info.AttackEvent{Info: info.AttackInfo{ActorIndex: member, Abil: abil, AttackTag: attacks.AttackTagReactionStellarSwirl}})
	}
	active, off1, off2 := v.Index(), v.Index()+1, v.Index()+2

	c.Events.Emit(event.OnStellarSwirl, nil, &info.AttackEvent{})
	for i, want := range []float64{flat, flat, flat} {
		if got := share([]int{off1, active, off2}[i], "swirl"); !near(got, want) {
			t.Errorf("first attack, contribution %d: flat %v, want %v", i, got, want)
		}
	}
	if v.lead != 4 || v.chorus != 0 {
		t.Errorf("after one attack: lead %d chorus %d, want 4 and 0", v.lead, v.chorus)
	}
	c.Events.Emit(event.OnStellarSwirl, nil, &info.AttackEvent{})
	if a, b := share(active, "swirl"), share(off1, "swirl"); !near(a, flat) || b != 0 {
		t.Errorf("second attack: active %v off-field %v, want %v and 0 (no Chorus left)", a, b, flat)
	}
	if got := share(active, detonation); !near(got, flat) || v.lead != 2 {
		t.Errorf("detonation in the same frame is its own attack: flat %v lead %d, want %v and 2", got, v.lead, flat)
	}
}
