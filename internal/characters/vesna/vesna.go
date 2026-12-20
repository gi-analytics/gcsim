// Package vesna: Vesna, Anemo sword. Talent values: Nanoka 10000143 (7.2.54).
//
// Armed for Action (Elemental Skill): The Art of Victory enters the mode for 15s (18s CD) and adds 60 Sword Essence;
// the Burst adds 30 in or out of the mode (max 90). In the mode each Skill press is Windborne Sword (30 Essence), which
// levels 1 -> 3; the mode ends after 3 Lv. 3 uses (C1: 4), when she leaves the field, or on its timer, and clears the
// Essence. In the mode Normal and Charged Attacks are Anemo and each summons Wind Pinions (+5 Essence each).
// Spirit Blades deal Stellar Swirl DMG instead when Radiance: Stellar Swirl is active as they land.
package vesna

import (
	"math"

	tmpl "github.com/genshinsim/gcsim/internal/template/character"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/reactable"
)

const (
	essenceSkill  = 60.0
	essenceBurst  = 30.0
	essencePinion = 5.0
	essenceCost   = 30.0
	essenceMax    = 90.0

	modeDuration = 15 * 60
	skillCD      = 18 * 60
	burstCD      = 15 * 60

	lv3Uses   = 3
	lv3UsesC1 = 4
	// The last Lv. 3 ends the mode when Vesna leaves its state: min(the action's length, 1.205s) after the press.
	lv3ExitMax = 1.205 * 60

	particleICDKey = "vesna-particle-icd"
	particleICD    = 150
)

const never = math.MaxInt32

type char struct {
	*tmpl.Character

	// Armed for Action. modeEnd is an absolute frame; the mode is up while Core.F < modeEnd.
	modeEnd   int
	modeToken int
	essence   float64
	level     int
	lv3       int
	lv3Max    int
	firstFree bool
	exitAt    int

	// C6 Transpose window (absolute frame) and whether the last action was a Transpose.
	transposeUntil int
	afterTranspose bool
	transposedNow  bool

	// A1 Disciplinary Action stacks: expiry frames. Leaving the field clears them; a Spirit Blade summoned before she
	// left keeps that stint's stacks (parked) when it lands after the swap.
	stacks  []int
	parked  []int
	stint   int
	onField bool
	// bladeStacks is the stack count a landing Spirit Blade reads (C2 ATK); -1 outside a blade's snapshot.
	bladeStacks int
}

func NewChar(s *core.Core, w *character.CharWrapper, _ info.CharacterProfile) error {
	c := char{}
	c.Character = tmpl.NewWithWrapper(s, w)

	c.EnergyMax = 60
	c.SkillCon = 3
	c.BurstCon = 5
	c.NormalHitNum = normalHitNum

	c.modeEnd = -1
	c.exitAt = never
	c.transposeUntil = -1
	c.bladeStacks = -1
	c.lv3Max = lv3Uses
	if c.Base.Cons >= 1 {
		c.lv3Max = lv3UsesC1
	}

	w.Character = &c
	return nil
}

func (c *char) Init() error {
	c.jubileeInit()
	c.a1Init()
	c.a4Init()
	c.c1Init()
	c.c2Init()
	c.c6Init()
	c.Core.Events.Subscribe(event.OnCharacterSwap, func(args ...any) {
		if args[0].(int) != c.Index() || !c.onField {
			return
		}
		c.onField = false
		c.afterTranspose = false
		c.parked = c.liveStacks()
		c.stint++
		c.transposeUntil = -1
		if c.inMode() {
			c.exitMode()
		}
		c.stacks = nil
	}, "vesna-leave-field")
	// A Charged Attack cannot follow a Transpose directly: remember whether the last executed action was one.
	c.Core.Events.Subscribe(event.OnActionExec, func(args ...any) {
		c.afterTranspose = c.transposedNow
		c.transposedNow = false
	}, "vesna-after-transpose")
	return nil
}

func (c *char) inMode() bool { return c.Core.F < c.modeEnd }

func (c *char) exitMode() {
	c.modeEnd = -1
	c.modeToken++
	c.essence = 0
	c.level = 0
	c.lv3 = 0
	c.exitAt = never
	c.firstFree = false
}

// settle: the last Lv. 3 ends the mode when she leaves its state; an action at that frame sees it ended.
func (c *char) settle() {
	if c.Core.F >= c.exitAt {
		c.exitMode()
	}
}

func (c *char) inTranspose() bool { return c.Base.Cons >= 6 && c.Core.F < c.transposeUntil }

func (c *char) freeLv3() bool { return c.Base.Cons >= 1 && c.firstFree && c.level >= 2 }

func (c *char) addEssence(v float64) { c.essence = min(essenceMax, c.essence+v) }

// startAction: bookkeeping every Vesna action shares.
func (c *char) startAction() {
	c.settle()
	c.onField = true
}

func (c *char) ActionReady(a action.Action, p map[string]int) (bool, action.Failure) {
	if a == action.ActionSkill {
		c.settle()
		if c.inTranspose() {
			return true, action.NoFailure
		}
		if c.inMode() {
			if c.essence < essenceCost && !c.freeLv3() {
				return false, action.SkillCD
			}
			return true, action.NoFailure
		}
	}
	return c.Character.ActionReady(a, p)
}

func (c *char) Condition(fields []string) (any, error) {
	switch fields[0] {
	case "essence":
		c.settle()
		return c.essence, nil
	case "mode":
		c.settle()
		return c.inMode(), nil
	case "level":
		return c.level, nil
	case "stacks":
		return len(c.liveStacks()), nil
	}
	return c.Character.Condition(fields)
}

func (c *char) radiance() bool { return c.StatusIsActive(reactable.RadianceSwirlKey) }

func frame(f float64) int { return int(math.Round(f)) }
