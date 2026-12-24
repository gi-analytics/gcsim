package danica

import (
	"github.com/genshinsim/gcsim/internal/frames"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/glog"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/player/shield"
)

type skillMode int

const (
	modeOrdinary  skillMode = iota
	modeEntry               // Will to Protect on a swap-in
	modeC2Entry             // C2: Entry inside C2_EntryPending, no Will or cooldown gate
	modePurge               // Will to Purge on field
	modeEmpowered           // C2: empowered Will to Purge inside the post-Entry window
)

const (
	anchorDuration = 25 * 60
	entryCD        = 16 * 60
	skillCD        = 18 * 60

	particleICDKey = "danica-particle-icd"
	particleICD    = 16 * 60
	particleCount  = 5

	// reference kit RECORDED_TIMINGS.danica (frames)
	skillHitmark   = 23 // E press -> her own number (23 / 24 / 25 / 23f in three clips)
	skillCDStart   = 20 // her cooldown shows 20-21f after the press: it starts with the attack
	skillToBurst   = 33 // E -> Q usable; also used for E -> swap
	skillToNormal  = 65 // E press -> first Anchor N1 hit (Normals are hit-aligned)
	entryHitmark   = 43 // from the frame she is on the field: 42-43f in seven filmed turns
	entryToBurst   = 63
	purgeHitmark   = 33
	purgeToBurst   = 59
	purgeToN4At3   = 99  // Purge press -> N4 hit at 3 A4 stacks
	purgeToN4Via3  = 159 // Purge press -> N3 -> N4 hit at 2 A4 stacks
	roughSkill     = 48
	auraInterval   = 18 // 0.3s
	auraDuration   = 60 // 1s
	purgeMaxCount  = 5
	skipMax        = 3
	a4MaxStacks    = 3
	c2EntryPending = 3 * 60
	c2PostEntry    = 6 * 60
	c2Hold         = 15 // 0.25s held Attack
	c2EmpowerDur   = 3 * 60
)

var (
	skillFrames []int
	entryFrames []int
)

func init() {
	skillFrames = frames.InitAbilSlice(roughSkill)
	skillFrames[action.ActionBurst] = skillToBurst
	skillFrames[action.ActionSwap] = skillToBurst // E -> Q usable stands in
	skillFrames[action.ActionAttack] = skillToNormal - anchorHitmark

	entryFrames = frames.InitAbilSlice(roughSkill)
	entryFrames[action.ActionBurst] = entryToBurst
	setLength(skillFrames)
	setLength(entryFrames)
}

// setLength makes the animation last until the longest cancel: gcsim frees every action once
// AnimationLength has passed, so a transition longer than it would otherwise be cut short.
func setLength(f []int) {
	m := 0
	for i, v := range f {
		if i != int(action.InvalidAction) {
			m = max(m, v)
		}
	}
	f[action.InvalidAction] = m
}

func (c *char) c2EntryReady() bool {
	return c.Base.Cons >= 2 && !c.c2Used && c.Core.F < c.c2PendingEnd
}

func (c *char) c2HoldReady() bool {
	return c.Base.Cons >= 2 && c.alive() && c.Core.F < c.postEntryEnd && c.Core.Player.Active() == c.Index()
}

// skillMode reads the E button by context, as the text names the special Skill: Will to Protect when
// switched in at maximum Will, Will to Purge on the field at maximum Will.
func (c *char) skillMode() skillMode {
	if c.c2EntryReady() {
		return modeC2Entry
	}
	if c.swappedIn {
		if c.alive() && !c.cleaner && c.will >= willMax && c.Character.Charges(action.ActionSpecialSkill) > 0 {
			return modeEntry
		}
		return modeOrdinary
	}
	if c.c2HoldReady() {
		return modeEmpowered
	}
	if c.alive() && !c.guard && c.will >= willMax {
		return modePurge
	}
	return modeOrdinary
}

func (c *char) Skill(p map[string]int) (action.Info, error) {
	switch c.skillMode() {
	case modeEntry:
		return c.entry(false), nil
	case modeC2Entry:
		return c.entry(true), nil
	case modePurge:
		return c.purge(false, 0), nil
	case modeEmpowered:
		return c.purge(true, 0), nil
	}
	if c.swappedIn && c.alive() && !c.cleaner && c.will >= willMax {
		c.Core.Log.NewEvent("danica: Entry ready on swap-in but on cooldown; ordinary E", glog.LogWarnings, c.Index())
	}
	return c.skillOrdinary(), nil
}

// Scouring Anchor: the Insert hit; summons the Storm Anchor at impact when none is present. With the
// Anchor present E deals its Insert hit and particles only (V3: no re-summon, no refresh).
func (c *char) skillOrdinary() action.Info {
	ai := info.AttackInfo{
		ActorIndex:       c.Index(),
		Abil:             "Scouring Anchor",
		AttackTag:        attacks.AttackTagElementalArt,
		ICDTag:           attacks.ICDTagNone,
		ICDGroup:         attacks.ICDGroupDefault,
		StrikeType:       attacks.StrikeTypeBlunt,
		Element:          attributes.Electro,
		Durability:       25,
		Mult:             skill[c.TalentLvlSkill()],
		HitlagHaltFrames: 0.04 * 60,
		HitlagFactor:     0.01,
		HitlagTimersOnly: true, // durations already contain her hitlag
	}
	ap := combat.NewCircleHitOnTarget(c.Core.Combat.PrimaryTarget(), nil, 5)
	c.Core.QueueAttack(ai, ap, skillHitmark, skillHitmark, c.particleCB)
	c.Core.Tasks.Add(func() {
		if !c.alive() {
			c.startAnchor()
		}
	}, skillHitmark)
	c.SetCDWithDelay(action.ActionSkill, skillCD, skillCDStart)

	return action.Info{
		Frames:          frames.NewAbilFunc(skillFrames),
		AnimationLength: skillFrames[action.InvalidAction],
		CanQueueAfter:   skillToBurst,
		State:           action.SkillState,
	}
}

func (c *char) startAnchor() {
	c.endAegis()
	c.leaveCleaner()
	c.endGuard()
	c.will = 0
	c.burstActive = false
	c.burstAtk = 0
	c.anchorSrc++
	c.anchorEnd = c.Core.F + anchorDuration
	// the summon clears the Entry cooldown and refills the C2 quills
	c.ResetActionCooldown(action.ActionSpecialSkill)
	c.resetQuills()
	c.Core.Log.NewEvent("danica: Storm Anchor summoned", glog.LogCharacterEvent, c.Index()).Write("ends", c.anchorEnd)
	c.auraTick(c.anchorSrc)
	c.watchAnchorEnd(c.anchorSrc)
}

func (c *char) watchAnchorEnd(src int) {
	end := c.anchorEnd
	c.Core.Tasks.Add(func() {
		if src != c.anchorSrc || c.anchorEnd != end {
			return
		}
		c.Core.Log.NewEvent("danica: Storm Anchor ends", glog.LogCharacterEvent, c.Index())
		c.leaveCleaner()
		c.endGuard()
		c.will = 0
	}, end-c.Core.F)
}

func (c *char) removeAnchor() {
	c.anchorEnd = c.Core.F
	c.anchorSrc++
	c.leaveCleaner()
	c.will = 0
	c.Core.Log.NewEvent("danica: Storm Anchor removed by the 5th Will to Purge", glog.LogCharacterEvent, c.Index())
}

func (c *char) particleCB(a info.AttackCB) {
	if a.Target.Type() != info.TargettableEnemy {
		return
	}
	if c.StatusIsActive(particleICDKey) {
		return
	}
	c.AddICD(particleICDKey, particleICD, true)
	c.Core.QueueParticle(c.Base.Key.String(), particleCount, attributes.Electro, c.ParticleDelay)
}

// Will to Protect (Entry): Royal Guard, Anchor refresh, Royal Aegis, Stellar-Conduct hit.
func (c *char) entry(c2 bool) action.Info {
	if c2 {
		if !c.alive() {
			c.startAnchor()
		}
		c.c2Used = true
		c.postEntryEnd = c.Core.F + c2PostEntry
		c.Core.Log.NewEvent("danica: C2 Entry (once per combat)", glog.LogCharacterEvent, c.Index())
	}
	c.c2PendingEnd = -1
	c.leaveCleaner()
	c.guard = true
	c.will = 0
	c.SetCD(action.ActionSpecialSkill, entryCD)
	// ATK cached with Guard form on, so the A4 ATK buff is included
	cache := c.TotalAtk()
	c.anchorEnd = c.Core.F + anchorDuration
	c.watchAnchorEnd(c.anchorSrc)
	c.addAegis(cache, false)
	c.resetQuills()
	c.c1Energy("danica-c1-entry")

	ai := info.AttackInfo{
		ActorIndex:       c.Index(),
		Abil:             "Will to Protect" + sscText,
		AttackTag:        attacks.AttackTagDirectStellarConduct,
		ICDTag:           attacks.ICDTagNone,
		ICDGroup:         attacks.ICDGroupDefault,
		StrikeType:       attacks.StrikeTypeDefault,
		Element:          attributes.Electro,
		Mult:             protectSSC[c.TalentLvlSkill()],
		IgnoreDefPercent: 1,
	}
	ap := combat.NewCircleHitOnTarget(c.Core.Combat.Player(), nil, 6)
	c.Core.QueueAttack(ai, ap, entryHitmark, entryHitmark, c.particleCB)

	return action.Info{
		Frames:          frames.NewAbilFunc(entryFrames),
		AnimationLength: entryFrames[action.InvalidAction],
		CanQueueAfter:   roughSkill,
		State:           action.SkillState,
	}
}

// Will to Purge: enters Maid: Cleaner. extraDelay is the C2 hold before an empowered Purge.
func (c *char) purge(empowered bool, extraDelay int) action.Info {
	c.c2PendingEnd = -1
	if empowered {
		c.empowerUntil = c.Core.F + extraDelay + c2EmpowerDur
		c.postEntryEnd = -1
		c.resetQuills()
	}
	c.endGuard()
	c.will = 0
	if c.cleaner {
		c.skip = min(c.skip+1, skipMax)
	} else {
		c.skip = 1
	}
	entered := !c.cleaner
	c.cleaner = true
	if c.Base.Cons >= 4 && entered {
		c.addAegis(c.TotalAtk(), true)
	}
	if c.Base.Ascension >= 4 {
		c.a4Stacks = min(c.a4Stacks+1, a4MaxStacks)
	}
	c.c1Energy("danica-c1-purge")
	stacks := c.a4Stacks
	c.Core.Log.NewEvent("danica: Will to Purge", glog.LogCharacterEvent, c.Index()).
		Write("empowered", empowered).Write("skip", c.skip).Write("a4_stacks", stacks)

	c.Core.Tasks.Add(func() { c.purgeHit(empowered) }, extraDelay+purgeHitmark)

	purgeFrames := frames.InitAbilSlice(roughSkill + extraDelay)
	purgeFrames[action.ActionBurst] = purgeToBurst + extraDelay
	switch {
	case !entered && c.purgeCount == purgeMaxCount-1:
		// the 5th Purge takes the Anchor along: an ordinary Normal follows
	case stacks >= 3:
		purgeFrames[action.ActionAttack] = purgeToN4At3 - anchorHitmark + extraDelay
	case stacks == 2:
		// Purge -> N3 -> N4 hit, less N3's own duration at that ATK SPD
		purgeFrames[action.ActionAttack] = purgeToN4Via3 - frames.AtkSpdAdjust(anchorGap[2], c.Stat(attributes.AtkSpd)) - anchorHitmark + extraDelay
	}
	setLength(purgeFrames)
	return action.Info{
		Frames:          frames.NewAbilFunc(purgeFrames),
		AnimationLength: purgeFrames[action.InvalidAction],
		CanQueueAfter:   roughSkill + extraDelay,
		State:           action.SkillState,
	}
}

func (c *char) purgeHit(empowered bool) {
	mult := purgeSSC[c.TalentLvlSkill()]
	if c.Core.F < c.burstEnd && c.starMode {
		bonus := burstPurgeBonus[c.TalentLvlBurst()]
		if c.Base.Cons >= 1 {
			bonus *= 1 + c1CleanerMult
		}
		mult *= 1 + bonus
	}
	if empowered && c.Core.F < c.empowerUntil {
		mult *= 1 + c2PurgeBonus
	}
	ai := info.AttackInfo{
		ActorIndex:       c.Index(),
		Abil:             "Will to Purge" + sscText,
		AttackTag:        attacks.AttackTagDirectStellarConduct,
		ICDTag:           attacks.ICDTagNone,
		ICDGroup:         attacks.ICDGroupDefault,
		StrikeType:       attacks.StrikeTypeDefault,
		Element:          attributes.Electro,
		Mult:             mult,
		IgnoreDefPercent: 1,
	}
	ap := combat.NewCircleHitOnTarget(c.Core.Combat.Player(), nil, 6)
	c.Core.QueueAttack(ai, ap, 0, 0)
	if c.cleaner {
		c.purgeCount++
		if c.purgeCount >= purgeMaxCount {
			c.Core.Tasks.Add(c.removeAnchor, 0)
		}
	}
}

func (c *char) leaveCleaner() {
	if !c.cleaner {
		return
	}
	if c.cleanerAegis {
		c.endAegis()
	}
	c.cleaner = false
	c.skip = 0
	c.purgeCount = 0
	c.a4Stacks = 0
	c.filled = false
	c.endBurst()
}

func (c *char) endGuard() {
	if !c.guard {
		return
	}
	c.guard = false
	c.endBurst()
}

// Royal Aegis: Shield DMG Absorption from the given ATK, Electro, one bar on the team entity, timed by
// the Anchor.
type aegisShield struct {
	*shield.Tmpl
}

func (c *char) addAegis(atk float64, fromCleaner bool) {
	c.endAegis()
	lvl := c.TalentLvlSkill()
	s := &aegisShield{Tmpl: &shield.Tmpl{
		ActorIndex: c.Index(),
		Target:     -1,
		Src:        c.Core.F,
		Name:       "Royal Aegis",
		ShieldType: shield.DanicaSkill,
		Ele:        attributes.Electro,
		HP:         atk*shieldATK[lvl] + shieldFlat[lvl],
		Expires:    c.anchorEnd,
	}}
	c.Core.Player.Shields.Add(s)
	c.aegis = s
	c.cleanerAegis = fromCleaner
}

func (c *char) endAegis() {
	if c.aegis != nil && c.aegis.Expires > c.Core.F+1 && c.Core.Player.Shields.Get(shield.DanicaSkill) == c.aegis {
		c.aegis.Expires = c.Core.F + 1
	}
	c.aegis = nil
	c.cleanerAegis = false
}

func (c *char) aegisUp() bool {
	return c.aegis != nil && c.Core.F < c.aegis.Expires && c.Core.Player.Shields.Get(shield.DanicaSkill) == c.aegis
}
