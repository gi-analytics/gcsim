package epochaladvent

import (
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/glog"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/modifier"
)

// Beta set (7.3). Values from the set text (paramList 0.2 / 0.2 / 3); Starspark cap 2. Behaviour:
//   - the 3s ConsumeTimer runs only while the wearer is on field (sim time, not hitlag), restarts on swap-in
//     and when Starsparks go 0 -> 1; off field the Starsparks and Undying Radiance stay;
//   - a Normal Attack grants one Starspark per entry into the NA state group: N1 N2 N3 grants one, the next
//     N1 after a Charged Attack, dash, skill or swap grants another;
//   - Elemental Skill / Burst grant one on use.
//
// Undying Radiance: +20% CRIT Rate on the wearer's Cryo DMG, +20% more when that hit is Stellar Glimmer
// reaction DMG (Stellar-Conduct / Stellar Swirl, direct or reaction).
const (
	setKey     = "epochaladvent"
	sparkCap   = 2
	decayFrame = 3 * 60
	crBase     = 0.20
	crStellar  = 0.20
)

type Set struct {
	Index int
	Count int

	core    *core.Core
	char    *character.CharWrapper
	sparks  int
	field   int // field frames counted toward the next lost Starspark
	last    int
	on      bool
	inChain bool
}

func (s *Set) SetIndex(idx int) { s.Index = idx }
func (s *Set) GetCount() int    { return s.Count }
func (s *Set) Init() error {
	if s.Count >= 4 {
		s.on = s.core.Player.Active() == s.char.Index()
		s.last = s.core.F
	}
	return nil
}

// settle advances the on-field ConsumeTimer to the current frame.
func (s *Set) settle() {
	t := s.core.F
	if t <= s.last {
		return
	}
	if s.on {
		s.field += t - s.last
		for s.field >= decayFrame && s.sparks > 0 {
			s.sparks--
			s.field -= decayFrame
		}
		if s.sparks == 0 {
			s.field = 0
		}
	}
	s.last = t
}

func (s *Set) gain(src string) {
	s.settle()
	if s.sparks == 0 {
		s.field = 0 // timer restarts on 0 -> 1
	}
	s.sparks = min(sparkCap, s.sparks+1)
	s.core.Log.NewEvent("epochal advent starspark gained", glog.LogArtifactEvent, s.char.Index()).
		Write("source", src).
		Write("starsparks", s.sparks)
}

func NewSet(c *core.Core, char *character.CharWrapper, count int, param map[string]int) (info.Set, error) {
	s := Set{Count: count, core: c, char: char}

	if count < 2 {
		return &s, nil
	}

	m := make([]float64, attributes.EndStatType)
	m[attributes.ATKP] = 0.18
	char.AddStatMod(character.StatMod{
		Base:         modifier.NewBase(setKey+"-2pc", -1),
		AffectedStat: attributes.ATKP,
		Amount: func() []float64 {
			return m
		},
	})

	if count < 4 {
		return &s, nil
	}

	c.Events.Subscribe(event.OnCharacterSwap, func(args ...any) {
		next := args[1].(int)
		s.settle()
		s.inChain = false
		if next == char.Index() && !s.on {
			s.field = 0 // ConsumeTimer re-applied on swap-in
		}
		s.on = next == char.Index()
	}, setKey+"-swap-"+char.Base.Key.String())

	c.Events.Subscribe(event.OnActionExec, func(args ...any) {
		if args[0].(int) != char.Index() {
			return
		}
		a := args[1].(action.Action)
		switch a {
		case action.ActionWait, action.ActionDelay:
			// not an animation state: leaves the NA chain as it is
			return
		case action.ActionAttack:
			entry := !s.inChain
			s.inChain = true
			if entry {
				s.gain("normal attack entry")
			}
		case action.ActionSkill:
			s.inChain = false
			s.gain("skill")
		case action.ActionBurst:
			s.inChain = false
			s.gain("burst")
		default:
			s.inChain = false
		}
	}, setKey+"-action-"+char.Base.Key.String())

	critRate := func(ae *info.AttackEvent) float64 {
		if ae.Info.Element != attributes.Cryo {
			return 0
		}
		s.settle()
		switch {
		case s.sparks == 0:
			return 0
		case ae.Info.AttackTag.IsStellar():
			return crBase + crStellar
		default:
			return crBase
		}
	}
	m4 := make([]float64, attributes.EndStatType)
	char.AddAttackMod(character.AttackMod{
		Base: modifier.NewBase(setKey+"-4pc", -1),
		Amount: func(ae *info.AttackEvent, _ info.Target) []float64 {
			m4[attributes.CR] = critRate(ae)
			if m4[attributes.CR] == 0 {
				return nil
			}
			return m4
		},
	})
	// the wearer's own share of a Stellar Swirl (its detonation is Cryo): shares get no attack mods
	c.Events.Subscribe(event.OnSpecialReactionAttack, func(args ...any) {
		ae := args[1].(*info.AttackEvent)
		if ae.Info.ActorIndex == char.Index() {
			ae.Snapshot.Stats[attributes.CR] += critRate(ae)
		}
	}, setKey+"-share-"+char.Base.Key.String())

	return &s, nil
}
