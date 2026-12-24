package cyno

import (
	tmpl "github.com/genshinsim/gcsim/internal/template/character"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/core/player"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
)

type char struct {
	*tmpl.Character
	revelation     bool
	burstEM        []float64
	burstExtension int
	burstSrc       int
	c1AtkSpd       []float64
	c1EM           []float64
	c1Src          int // the running hand-over check
	c1HandOverEnd  int
	c1Timer        int // remaining time of the state as last written (every 0.2s)
	c2Stacks       int
	c2RevStacks    [info.MaxChars]int // per character affected by Together We Rise
	c4Counter      int
	c6Stacks       int
	a1Extended     bool
	normalBCounter int
}

func NewChar(s *core.Core, w *character.CharWrapper, p info.CharacterProfile) error {
	c := char{}
	c.Character = tmpl.NewWithWrapper(s, w)

	c.EnergyMax = 80
	c.BurstCon = 3
	c.SkillCon = 5
	c.NormalHitNum = normalHitNum

	revelation, ok := p.Params["revelation"]
	if !ok {
		revelation = 1
	}
	c.revelation = revelation > 0

	w.Character = &c

	return nil
}

func (c *char) Init() error {
	c.burstInit()
	c.a1Extension()
	c.c1Init()
	c.c2Init()
	c.c4Init()

	return nil
}

func (c *char) AdvanceNormalIndex() {
	if c.StatusIsActive(burstKey) {
		c.normalBCounter++
		if c.normalBCounter == burstHitNum {
			c.normalBCounter = 0
		}
		return
	}
	c.NormalCounter++
	if c.NormalCounter == c.NormalHitNum {
		c.NormalCounter = 0
	}
}

func (c *char) ResetNormalCounter() {
	c.normalBCounter = 0
	c.NormalCounter = 0
}

func (c *char) NextNormalCounter() int {
	if c.StatusIsActive(burstKey) {
		return c.normalBCounter + 1
	}
	return c.NormalCounter + 1
}

func (c *char) NextQueueItemIsValid(k keys.Char, a action.Action, p map[string]int) error {
	if a == action.ActionCharge && c.StatusIsActive(burstKey) {
		// Burst needs to check separate normal counter for valid CA
		if c.normalBCounter == 0 {
			return player.ErrInvalidChargeAction
		}
		return nil
	}
	return c.Character.NextQueueItemIsValid(k, a, p)
}

func (c *char) ActionReady(a action.Action, p map[string]int) (bool, action.Failure) {
	if a != action.ActionSkill {
		return c.Character.ActionReady(a, p)
	}
	if c.StatusIsActive(burstKey) {
		if c.AvailableCDCharge[action.ActionSpecialSkill] <= 0 {
			return false, action.SkillCD
		}
		return true, action.NoFailure
	}
	if c.AvailableCDCharge[action.ActionSkill] <= 0 {
		return false, action.SkillCD
	}
	return true, action.NoFailure
}

func (c *char) ReduceActionCooldown(a action.Action, v int) {
	c.Character.ReduceActionCooldown(a, v)
	if a == action.ActionSkill {
		c.Character.ReduceActionCooldown(action.ActionSpecialSkill, v)
	}
}

func (c *char) ResetActionCooldown(a action.Action) {
	c.Character.ResetActionCooldown(a)
	if a == action.ActionSkill {
		c.Character.ResetActionCooldown(action.ActionSpecialSkill)
	}
}

// Condition: .cyno.endseer is 1 while an Endseer window (A1) is open, .cyno.pathclearer the Pactsworn Pathclearer frames
// left. Lets a config hold Mortuary Rite for Judication, as an "E!J" press does.
func (c *char) Condition(fields []string) (any, error) {
	switch fields[0] {
	case "endseer":
		if c.StatusIsActive(a1Key) {
			return 1, nil
		}
		return 0, nil
	case "pathclearer":
		return c.StatusDuration(burstKey), nil
	default:
		return c.Character.Condition(fields)
	}
}

func (c *char) AnimationStartDelay(k info.AnimationDelayKey) int {
	switch k {
	case info.AnimationXingqiuN0StartDelay:
		if c.StatusIsActive(burstKey) {
			return 12
		}
		return 10
	default:
		return c.Character.AnimationStartDelay(k)
	}
}
