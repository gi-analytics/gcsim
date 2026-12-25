package sandrone

import (
	"errors"

	tmpl "github.com/genshinsim/gcsim/internal/template/character"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
)

const (
	maxDecode       = 1000
	overdriveDecode = 995 // Power Overdrive starts from 99.5
)

type fagioState int

const (
	stateIdle fagioState = iota
	stateDecoding
	stateOverdriveCharge
	stateOverdriveIdle
)

type char struct {
	*tmpl.Character

	// decode values are stored as 10x the actual value to avoid floating point errors
	decode               int
	currSweepingFireTick int
	caLength             int
	caToBeams            bool
	caMaxBeams           int
	caBeamsRemaining     int
	caSrc                int
	skillSrc             int
	decayStop            int // the frame a Charged Attack's ExtraAttack starts: Decoding Power decays until then
	decayMissed          int // the frame of the last decay step that a Charged Attack or the Skill held back
	beamGains            int
	forceSrc             int // the beam's gain that sets Decoding Power to 100 after 0.25s; -1 when none is waiting
	releasedAt           int
	currFagio            fagioState
	// decode values are stored as 10x the actual value to avoid floating point errors
	a1DecreasedDecode int
	a1RefinedTactics  int
	c1From            int // C1: the party's bonus lasts from here while the Charged Attack states do,
	c1Until           int // at most until here
	c2stacks          int
	c6stacks          int
}

func NewChar(s *core.Core, w *character.CharWrapper, _ info.CharacterProfile) error {
	c := char{forceSrc: -1, releasedAt: -1, decayMissed: -1}
	c.Character = tmpl.NewWithWrapper(s, w)

	c.EnergyMax = 60
	c.BurstCon = 5
	c.NormalCon = 3
	c.NormalHitNum = normalHitNum

	w.Character = &c

	c.caMaxBeams = 3

	return nil
}

func (c *char) Init() error {
	c.a4Init()
	c.stellarInit()
	c.c1Init()
	c.c2Init()
	c.c4Init()
	c.c6Init()
	c.Core.Tasks.Add(c.decayTicker, decayInterval)
	return nil
}

func (c *char) NextQueueItemIsValid(k keys.Char, a action.Action, p map[string]int) error {
	if c.Core.Player.CurrentState() == action.SkillState {
		if a == action.ActionJump {
			return errors.New("cannot jump during skill")
		}

		if a == action.ActionWalk {
			return errors.New("cannot walk during skill")
		}
	}

	return c.Character.NextQueueItemIsValid(k, a, p)
}

func (c *char) AnimationStartDelay(k info.AnimationDelayKey) int {
	switch k {
	case info.AnimationXingqiuN0StartDelay:
		return 24
	case info.AnimationYelanN0StartDelay:
		return 17
	}
	return c.Character.AnimationStartDelay(k)
}
