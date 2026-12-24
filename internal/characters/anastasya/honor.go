package anastasya

import (
	"fmt"

	"github.com/genshinsim/gcsim/internal/frames"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/glog"
	"github.com/genshinsim/gcsim/pkg/core/info"
)

// Honor timings, rounded to whole frames. Each action runs from the previous action's last hit to its own last hit.
const (
	holdFrames  = 62 // 1.04s, hit at the end
	holdHitmark = 62

	evernightHitmark     = 121 // 2.015s
	evernightFramesAfter = 114 // 57/30 s when cast right after N3 (N3 -> Q); the hit is at its end
	evernightDuration    = 14 * 60
	blessingDuration     = 15 * 60

	honorDash   = 14 // her Blessing sprint: every action opens at 0.20 of its 70f clip
	honorN3Dash = 11 // 27f N3 hit -> next N1 hit, less N1's 15.6f
	honorN5Dash = 8  // 23.5f N5 hit -> next N1 hit, less N1's 15.6f

	honorSealMax      = 120
	honorDoomReady    = 119.5
	honorSealTimeGain = 0.5
	honorSealInterval = 6
	blessingFreeze    = 6

	doomPressDelay = 6 // 19/3 f from the previous hit to the press
)

// impact hitlag of the Honor Normal Attacks 1-5, seconds at factor 0.01 (Cryo and Stellar hits)
var honorHalt = []float64{0.02, 0.03, 0.03, 0.03, 0.03}

type honorNA struct {
	cryo            []int
	final           int
	finalAfterBurst int
	add             float64
	addDelay        int
}

var honorNAs = []honorNA{
	{nil, 16, 9, 10, 0},
	{[]int{25}, 38, 0, 20, 0},
	{nil, 21, 0, 20, 0},
	{[]int{28, 45}, 53, 0, 30, 0},
	{[]int{44, 54}, 63, 0, 30, 55},
}

// Doom presses, frames from the press input (press delay included): Cryo hits (press 1), the stage hit, the lock
// before the next press, and the press -> next press / N1 / swap lengths.
type doomPress struct {
	cryo    []int
	stage   int
	lock    int
	toPress int
	toN1    int
	toSwap  int
}

var doomPresses = []doomPress{
	{[]int{14, 20, 26, 32, 38}, 45, 36, 43, 39, 39},
	{nil, 36, 45, 52, 54, 54},
	{nil, 84, always, 110, 110, 105},
}

// Doom stage 1's five Cryo hits have an ICD tag of their own in the default group (3 hits / 2.5s), so the first and the fourth apply Cryo.
var doomCryoApplies = []bool{true, false, false, true, false}

func (c *char) blessed() bool { return c.Core.F < c.blessingEnd }

func (c *char) handlerLive() bool { return c.Core.F < c.handlerEnd }

func (c *char) c2HonorMult() float64 {
	if c.Base.Cons >= 2 && c.Core.F < c.c2HonorEnd {
		return c2HonorRatio
	}
	return 1
}

var holdFramesSlice = frames.InitAbilSlice(holdFrames)

// holdSkill: Hold E starts Blessing of Honor and Accolades and ends Love's Crown and handler.
func (c *char) holdSkill() (action.Info, error) {
	c.SetCD(action.ActionSkill, 15*60)
	c.endLove()
	c.accoladesEnd = c.Core.F + 20*60
	c.c2End = never
	if c.Base.Cons >= 2 {
		c.c2HonorEnd = c.Core.F + 15*60
	}
	c.c6HonorTrigger()
	c.blessingEnd = c.Core.F + blessingDuration
	c.blessingSrc++
	src := c.blessingSrc
	c.Core.Tasks.Add(func() { c.watchBlessing(src) }, blessingDuration)
	c.Core.Tasks.Add(func() {
		c.cryoHit("Hold Skill", attacks.AttackTagElementalArt, attacks.ICDTagNone, attacks.ICDGroupDefault, 25, skillHold[c.TalentLvlSkill()], 0, c.particleCB)
	}, holdHitmark)
	return action.Info{
		Frames:          frames.NewAbilFunc(holdFramesSlice),
		AnimationLength: holdFrames,
		CanQueueAfter:   holdFrames,
		State:           action.SkillState,
	}, nil
}

func (c *char) watchBlessing(src int) {
	if src != c.blessingSrc {
		return
	}
	if c.Core.F < c.blessingEnd {
		c.Core.Tasks.Add(func() { c.watchBlessing(src) }, c.blessingEnd-c.Core.F)
		return
	}
	c.endBlessing()
}

func (c *char) endBlessing() {
	if c.blessingEnd == never {
		return
	}
	c.blessingEnd = never
	c.blessingSrc++
	c.afterBurst = false
	c.c6ReadyEnd = never
	c.stopHandler()
}

func (c *char) honorRows(n int) (cryo, ssc, ssw []float64) {
	switch n {
	case 1:
		return honor1Cryo, honor1SSC, honor1SSw
	case 2:
		return honor2Cryo, honor2SSC, honor2SSw
	case 3:
		return honor3Cryo, honor3SSC, honor3SSw
	case 4:
		return honor4Cryo, honor4SSC, honor4SSw
	default:
		return honor5Cryo, honor5SSC, honor5SSw
	}
}

// honorAttack: Normal Attacks 1-5 during Blessing of Honor (Cryo hits, then a Stellar final under Radiance, or the
// row's last Cryo component without it). Each adds to Evernight's seal.
func (c *char) honorAttack() (action.Info, error) {
	n := c.NormalCounter + 1
	t := honorNAs[n-1]
	final := t.final
	if c.afterBurst && t.finalAfterBurst > 0 {
		final = t.finalAfterBurst
	}
	c.afterBurst = false
	c.lastHonorN = n
	lvl := c.TalentLvlSkill()
	cryo, ssc, ssw := c.honorRows(n)
	abil := fmt.Sprintf("Honor %v-Hit", n)
	for _, d := range t.cryo {
		c.Core.Tasks.Add(func() {
			c.cryoHit(abil, attacks.AttackTagNormal, attacks.ICDTagAnastasyaHonorNA, attacks.ICDGroupAnastasyaHonorNA, 25, cryo[lvl]*c.c2HonorMult(), honorHalt[n-1], nil)
		}, d)
	}
	c.Core.Tasks.Add(func() {
		if c.radiance() != radianceNone {
			c.stellarHit(abil, ssc[lvl], ssw[lvl], false, c.c2HonorMult(), honorHalt[n-1])
			return
		}
		c.cryoHit(abil, attacks.AttackTagNormal, attacks.ICDTagAnastasyaHonorNA, attacks.ICDGroupAnastasyaHonorNA, 25, cryo[lvl]*c.c2HonorMult(), honorHalt[n-1], nil)
	}, final)
	if c.handlerLive() {
		src := c.handlerSrc
		add := func() {
			if src == c.handlerSrc && c.handlerLive() {
				c.gainSeal(t.add)
			}
		}
		if t.addDelay == 0 {
			add()
		} else {
			c.Core.Tasks.Add(add, t.addDelay)
		}
	}
	defer c.AdvanceNormalIndex()
	return action.Info{
		Frames:          func(action.Action) int { return final },
		AnimationLength: final,
		CanQueueAfter:   final,
		State:           action.NormalAttackState,
	}, nil
}

// evernight: Elemental Burst during Blessing. Seals and freezes the teammates for 14s from the hit; the seal grows
// by 0.5 per 0.1s and per Normal Attack, and the Blessing timer is held while it runs.
func (c *char) evernight() (action.Info, error) {
	c.SetCD(action.ActionBurst, 18*60)
	c.ConsumeEnergy(6)
	f := evernightHitmark
	last := c.Core.Player.LastAction
	if last.Char == c.Index() && last.Type == action.ActionAttack && c.lastHonorN == 3 {
		f = evernightFramesAfter
	}
	c.endLove()
	c.stopHandler()
	c.sharingEnd = never
	for _, i := range c.teammates() {
		c.sealedEnd[i], c.frozenEnd[i] = never, never
	}
	src := c.blessingSrc
	c.Core.Tasks.Add(func() {
		if src == c.blessingSrc && c.blessed() {
			c.startHandler()
		}
	}, f)
	c.afterBurst = true
	return action.Info{
		Frames:          func(action.Action) int { return f },
		AnimationLength: f,
		CanQueueAfter:   f,
		State:           action.BurstState,
	}, nil
}

func (c *char) startHandler() {
	c.handlerSrc++
	src := c.handlerSrc
	c.handlerEnd = c.Core.F + evernightDuration
	c.honorValue, c.doomPresses, c.doomFreed, c.pressLockEnd = 0, 0, nil, never
	for _, i := range c.teammates() {
		c.frozenEnd[i], c.sealedEnd[i] = always, always
	}
	var tick func()
	tick = func() {
		if src != c.handlerSrc || !c.handlerLive() {
			return
		}
		c.gainSeal(honorSealTimeGain)
		if c.blessed() {
			c.blessingEnd = min(c.Core.F+99*60, c.blessingEnd+blessingFreeze)
		}
		c.Core.Tasks.Add(tick, honorSealInterval)
	}
	c.Core.Tasks.Add(tick, honorSealInterval)
	c.Core.Tasks.Add(func() {
		if src == c.handlerSrc {
			c.stopHandler()
		}
	}, evernightDuration)
	c.stellarHit("The Evernight Yields to Dawn", evernightSSC[c.TalentLvlBurst()], evernightSSw[c.TalentLvlBurst()], false, c.c2HonorMult(), 0)
}

// stopHandler: Evernight's seal ends (Doom 3, its 14s, Blessing ending). Frozen teammates may swap in again and
// stay Sealed 8s more.
func (c *char) stopHandler() {
	if c.handlerEnd == never {
		return
	}
	c.handlerEnd = never
	c.handlerSrc++
	c.honorValue, c.doomPresses, c.doomFreed, c.pressLockEnd = 0, 0, nil, never
	for _, i := range c.teammates() {
		c.frozenEnd[i] = min(c.frozenEnd[i], c.Core.F)
		if c.sealedEnd[i] == always {
			c.sealedEnd[i] = c.Core.F + sharingTailSecs*60
		}
	}
}

// gainSeal: Evernight's seal value; Doom becoming ready ends C6's free press and the teammates' Sealed state (8s later). A Doom press only lets one of them swap
// in again.
func (c *char) gainSeal(add float64) {
	c.honorValue = min(honorSealMax, c.honorValue+add)
	if c.honorValue < honorDoomReady-1e-9 {
		return
	}
	c.c6ReadyEnd = never
	for _, i := range c.teammates() {
		if c.sealedEnd[i] == always {
			c.sealedEnd[i] = c.Core.F + sharingTailSecs*60
		}
	}
}

// doomBlock is why a Doom press is not available now ("" when it is).
func (c *char) doomBlock() string {
	switch {
	case !c.handlerLive():
		return "Evernight's seal is not running"
	case c.doomPresses >= 3:
		return "all three Doom presses are used"
	case c.Core.F < c.pressLockEnd:
		return "the Skill button is locked after the last Doom press"
	case c.honorValue < honorDoomReady-1e-9:
		return fmt.Sprintf("Doom needs Evernight's seal at %v+ (now %.1f)", honorDoomReady, c.honorValue)
	}
	return ""
}

func doomFrames(t doomPress) func(action.Action) int {
	return func(a action.Action) int {
		switch a {
		case action.ActionSkill:
			return t.toPress
		case action.ActionSwap:
			return t.toSwap
		default:
			return t.toN1
		}
	}
}

// doom: one Doom press (Palestar Edict: Doom). Press 1 adds five Cryo hits; press k's stage hit frees one frozen
// teammate (param free = party slot 1-4, else the first in party order); press 3 ends Evernight's seal.
func (c *char) doom(p map[string]int) (action.Info, error) {
	if c.Core.F < c.c6ReadyEnd {
		return c.c6Doom()
	}
	if why := c.doomBlock(); why != "" {
		return action.Info{}, fmt.Errorf("anastasya: Doom press refused: %v", why)
	}
	c.doomPresses++
	press := c.doomPresses
	t := doomPresses[press-1]
	if t.lock == always {
		c.pressLockEnd = always
	} else {
		c.pressLockEnd = c.Core.F + t.lock
	}
	target := -1
	if slot, ok := p["free"]; ok && slot >= 1 && slot <= len(c.frozenEnd) && slot-1 != c.Index() {
		target = slot - 1
	}
	if target < 0 {
		for _, i := range c.teammates() {
			if c.frozenEnd[i] == always && !c.freed(i) {
				target = i
				break
			}
		}
	}
	if target >= 0 {
		c.doomFreed = append(c.doomFreed, target)
	}
	src := c.handlerSrc
	lvl := c.TalentLvlBurst()
	for j, d := range t.cryo {
		dur := info.Durability(0)
		if doomCryoApplies[j] {
			dur = 25
		}
		c.Core.Tasks.Add(func() {
			c.cryoHit("Doom 1-Hit", attacks.AttackTagElementalArt, attacks.ICDTagNone, attacks.ICDGroupDefault, dur, doomCryo[lvl]*c.c2HonorMult(), 0, nil)
		}, d)
	}
	ssc, ssw := doomRow(press)
	c.Core.Tasks.Add(func() {
		if src != c.handlerSrc {
			c.Core.Log.NewEvent(fmt.Sprintf("Doom %v-Hit skipped: it would land after Evernight's seal ended", press), glog.LogWarnings, c.Index())
			return
		}
		c.stellarHit(fmt.Sprintf("Doom %v-Hit", press), ssc[lvl], ssw[lvl], false, c.c2HonorMult(), 0)
		if target >= 0 && c.frozenEnd[target] == always {
			c.frozenEnd[target] = c.Core.F + 6
		}
		if press == 3 {
			c.stopHandler()
		}
	}, t.stage)
	return action.Info{
		Frames:          doomFrames(t),
		AnimationLength: max(t.toN1, t.toSwap),
		CanQueueAfter:   min(t.toPress, t.toN1, t.toSwap),
		State:           action.SkillState,
	}, nil
}

func (c *char) freed(i int) bool {
	for _, j := range c.doomFreed {
		if j == i {
			return true
		}
	}
	return false
}

func doomRow(press int) (ssc, ssw []float64) {
	switch press {
	case 1:
		return doom1SSC, doom1SSw
	case 2:
		return doom2SSC, doom2SSw
	default:
		return doom3SSC, doom3SSw
	}
}
