// Package anastasya implements Anastasya (the Tsaritsa), beta 7.3 (V3 kit).
//
// Love (tap E,
// Palestar Crown, To the New World, Sealing, Triumph) and Honor (hold E, Blessing of Honor Normal Attacks,
// The Evernight Yields to Dawn, Doom), Accolades sharing, Stellar Jubilee, Lament for the Lost and C1/C2/C4/C6.
// Talent values: Nanoka 7.2.54. Action frames are whole frames (an action starts at the previous action's last hit
// and runs to its own last hit).
// Ordinary bow Normal/Aimed/Plunge attacks are not implemented (no frames); they return an error.
package anastasya

import (
	"errors"

	tmpl "github.com/genshinsim/gcsim/internal/template/character"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/glog"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
)

const (
	never  = -1
	always = 1 << 40

	particleICDKey = "anastasya-particle-icd"
)

type char struct {
	*tmpl.Character

	// Love: Palestar Crown, To the New World handler, Sealing, Triumph.
	crownSrc          int
	crownEnd          int
	qSrc              int
	qEnd              int
	qBonusEnd         int
	sealStarted       bool
	sealed            bool
	sealValue         float64
	windowGain        float64
	sealReactionReady int
	sharingEnd        int
	graceEnd          int
	swappedIn         bool

	// Accolades and constellation windows.
	accoladesEnd int
	c2End        int
	c2HonorEnd   int

	// Honor: Blessing of Honor, Evernight's seal, Doom.
	blessingSrc  int
	blessingEnd  int
	handlerSrc   int
	handlerEnd   int
	honorValue   float64
	doomPresses  int
	doomFreed    []int
	pressLockEnd int
	frozenEnd    []int
	sealedEnd    []int
	afterBurst   bool
	lastHonorN   int

	// C6.
	c6TriggerReady     int
	c6ReadyEnd         int
	c6ElevationEnd     int
	c6TriumphEnd       int
	c6LoveHandlerEnd   int
	c6LoveThinkStart   int
	c6LoveElevationEnd int
	virtualHit         bool
}

func NewChar(s *core.Core, w *character.CharWrapper, _ info.CharacterProfile) error {
	c := char{}
	c.Character = tmpl.NewWithWrapper(s, w)

	c.EnergyMax = 50
	c.NormalHitNum = 5
	c.BurstCon = 3
	c.SkillCon = 5

	w.Character = &c

	c.crownEnd, c.qEnd, c.qBonusEnd, c.sharingEnd, c.graceEnd = never, never, never, never, never
	c.sealReactionReady, c.accoladesEnd, c.c2End, c.c2HonorEnd = never, never, never, never
	c.blessingEnd, c.handlerEnd, c.pressLockEnd = never, never, never
	c.c6TriggerReady, c.c6ReadyEnd, c.c6ElevationEnd = never, never, never
	c.c6TriumphEnd, c.c6LoveHandlerEnd, c.c6LoveThinkStart, c.c6LoveElevationEnd = never, never, never, never
	return nil
}

func (c *char) Init() error {
	n := len(c.Core.Player.Chars())
	c.frozenEnd = make([]int, n)
	c.sealedEnd = make([]int, n)
	for i := range n {
		c.frozenEnd[i], c.sealedEnd[i] = never, never
	}
	c.a1Init()
	c.a4Init()
	c.jubileeInit()
	c.loveInit()
	c.c1Init()
	c.c2Init()
	c.c6Init()
	c.swapInit()
	return nil
}

func (c *char) teammates() []int {
	out := []int{}
	for i := range c.Core.Player.Chars() {
		if i != c.Index() {
			out = append(out, i)
		}
	}
	return out
}

// swapInit: leaving the field starts Love's Sealing (after To the New World), ends Blessing of Honor (and with it
// Evernight's seal) unless the swap goes to a frozen teammate, and fires Love C6's Triumph-equivalent. Entering
// marks the swap-in that may perform Triumph.
func (c *char) swapInit() {
	c.Core.Events.Subscribe(event.OnCharacterSwap, func(args ...any) {
		prev := args[0].(int)
		next := args[1].(int)
		if next == c.Index() {
			c.swappedIn = true
			if c.sealed {
				c.Core.Log.NewEvent("anastasya swapped in while Sealed (the game does not allow this)", glog.LogWarnings, c.Index()).
					Write("seal", c.sealValue)
			}
			return
		}
		if prev != c.Index() {
			return
		}
		c.startSeal()
		if c.Core.F >= c.frozenEnd[next] {
			c.endBlessing()
		} else {
			c.Core.Log.NewEvent("anastasya swapped to a teammate frozen by Evernight (the game does not allow this)", glog.LogWarnings, c.Index()).
				Write("target", next)
		}
		c.c6TriumphOnSwapOut()
	}, "anastasya-swap")
}

func (c *char) ActionReady(a action.Action, p map[string]int) (bool, action.Failure) {
	if c.sealed && a != action.ActionSwap {
		return false, action.CharacterDeceased
	}
	if a == action.ActionSkill {
		if c.blessed() {
			if c.Core.F < c.c6ReadyEnd {
				return c.Core.F >= c.pressLockEnd, action.SkillCD
			}
			return c.doomBlock() == "", action.SkillCD
		}
		if p["hold"] != 1 && c.triumphReady() {
			return true, action.NoFailure
		}
	}
	return c.Character.ActionReady(a, p)
}

func (c *char) NextQueueItemIsValid(k keys.Char, a action.Action, p map[string]int) error {
	if c.triumphReady() && a != action.ActionSkill && a != action.ActionSwap && a != action.ActionWait {
		return errors.New("anastasya: a ready swap-in performs Triumph first; use skill")
	}
	return c.Character.NextQueueItemIsValid(k, a, p)
}

func (c *char) Skill(p map[string]int) (action.Info, error) {
	defer func() { c.swappedIn = false }()
	if c.blessed() {
		if p["hold"] == 1 {
			return action.Info{}, errors.New("anastasya: during Blessing of Honor the Skill is Doom (press), not a hold")
		}
		return c.doom(p)
	}
	if p["hold"] == 1 {
		return c.holdSkill()
	}
	if c.triumphReady() {
		return c.triumph()
	}
	return c.tapSkill()
}

func (c *char) Burst(p map[string]int) (action.Info, error) {
	defer func() { c.swappedIn = false }()
	if c.blessed() {
		return c.evernight()
	}
	return c.loveBurst()
}

func (c *char) Attack(p map[string]int) (action.Info, error) {
	defer func() { c.swappedIn = false }()
	if !c.blessed() {
		return action.Info{}, errors.New("anastasya: ordinary bow Normal Attacks are not implemented (only Blessing of Honor Normal Attacks)")
	}
	return c.honorAttack()
}

func (c *char) Dash(p map[string]int) (action.Info, error) {
	defer func() { c.swappedIn = false }()
	ai, err := c.Character.Dash(p)
	if err != nil {
		return ai, err
	}
	if !c.blessed() {
		return ai, nil
	}
	// Blessing of Honor has its own, shorter sprint. Into N1 straight after N3 or N5 the measured cancels hold.
	attack := honorDash
	if last := c.Core.Player.LastAction; last.Char == c.Index() && last.Type == action.ActionAttack {
		switch c.lastHonorN {
		case 3:
			attack = honorN3Dash
		case 5:
			attack = honorN5Dash
		}
	}
	jump := ai.Frames(action.ActionJump)
	ai.Frames = func(a action.Action) int {
		switch a {
		case action.ActionJump:
			return jump
		case action.ActionAttack:
			return attack
		default:
			return honorDash
		}
	}
	ai.AnimationLength = honorDash
	ai.CanQueueAfter = min(attack, jump)
	return ai, nil
}

func (c *char) particleCB(a info.AttackCB) {
	if a.Target.Type() != info.TargettableEnemy {
		return
	}
	if c.StatusIsActive(particleICDKey) {
		return
	}
	c.AddICD(particleICDKey, 15*60, false)
	c.Core.QueueParticle(c.Base.Key.String(), 5, attributes.Cryo, c.ParticleDelay)
}
