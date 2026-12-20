package danica

import (
	"github.com/genshinsim/gcsim/internal/frames"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/glog"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/modifier"
)

const (
	burstDuration   = 20 * 60
	burstCD         = 18 * 60
	burstFirstHit   = 102 // Q press -> first number after the cutscene
	burstToSkill    = 104 // Q press -> Will to Purge press
	burstCutscene   = 99  // Q press -> gameplay view returns; Q -> anything but E
	burstPoll       = 6   // StarMode / Combat state polled every 0.1s
	burstTeamAtkKey = "danica-burst-atk"
)

var (
	burstFrames  []int
	burstOffsets = []int{0, 10, 18, 32, 67}
	burstGauges  = []info.Durability{25, 0, 25, 0, 25}
	burstHitlag  = []float64{0.03, 0.02, 0.02, 0.03, 0.06}
)

func init() {
	burstFrames = frames.InitAbilSlice(burstCutscene)
	burstFrames[action.ActionSkill] = burstToSkill
	setLength(burstFrames)
}

// Rite to Cleanse the World: five Electro hits; Radiance adds a Stellar-Conduct hit to hits 1 and 5.
// For 20s, enhanced Royal Guard (Royal Guard + StarMode) gives the party capped flat ATK, snapshot when
// it activates, and StarMode raises Will to Purge DMG; Burst + StarMode + Cleaner fills Will once per
// Cleaner. Royal Guard or Cleaner ending ends the Burst.
func (c *char) Burst(p map[string]int) (action.Info, error) {
	c.burstEnd = c.Core.F + burstDuration
	c.burstActive = false
	c.burstAtk = 0
	c.starMode = false
	c.burstSrc++
	src := c.burstSrc
	c.burstUpdate(src)

	for i, off := range burstOffsets {
		c.Core.Tasks.Add(func() { c.burstHit(i) }, burstFirstHit+off)
	}

	c.ConsumeEnergy(0)
	c.SetCD(action.ActionBurst, burstCD)
	return action.Info{
		Frames:          frames.NewAbilFunc(burstFrames),
		AnimationLength: burstFrames[action.InvalidAction],
		CanQueueAfter:   burstCutscene,
		State:           action.BurstState,
	}, nil
}

func (c *char) burstHit(i int) {
	lvl := c.TalentLvlBurst()
	ai := info.AttackInfo{
		ActorIndex:       c.Index(),
		AttackTag:        attacks.AttackTagElementalBurst,
		ICDTag:           attacks.ICDTagNone,
		ICDGroup:         attacks.ICDGroupDefault,
		StrikeType:       attacks.StrikeTypeDefault,
		Element:          attributes.Electro,
		Durability:       burstGauges[i],
		HitlagHaltFrames: burstHitlag[i] * 60,
		HitlagFactor:     0.01,
		IsDeployable:     true, // durations already contain her hitlag
	}
	ap := combat.NewCircleHitOnTarget(c.Core.Combat.PrimaryTarget(), nil, 6)
	var ssc float64
	switch i {
	case 0:
		ai.Abil = "Rite to Cleanse the World 1-Hit"
		ai.Mult = burst1[lvl]
		ssc = burst1SSC[lvl]
	case 4:
		ai.Abil = "Rite to Cleanse the World 5-Hit"
		ai.Mult = burst5[lvl]
		ssc = burst5SSC[lvl]
	default:
		ai.Abil = "Rite to Cleanse the World 2/3/4-Hit"
		ai.Mult = burstMid[lvl]
	}
	if ssc > 0 && c.radiance() {
		s := ai
		s.Abil += sscText
		s.AttackTag = attacks.AttackTagDirectStellarConduct
		s.Durability = 0
		s.Mult = ssc
		s.IgnoreDefPercent = 1
		c.Core.QueueAttack(s, ap, 0, 0)
	}
	c.Core.QueueAttack(ai, ap, 0, 0)
}

func (c *char) burstUpdate(src int) {
	if src != c.burstSrc || c.Core.F >= c.burstEnd {
		return
	}
	c.starMode = c.radiance()
	enabled := c.alive() && c.guard && c.starMode
	if c.alive() && c.cleaner && c.starMode && !c.filled {
		c.will = willMax
		c.filled = true
		c.Core.Log.NewEvent("danica: Burst fills Will (Cleaner + StarMode)", glog.LogCharacterEvent, c.Index())
	}
	if enabled && !c.burstActive {
		atk := c.TotalAtk()
		ratio := burstAtkRatio[c.TalentLvlBurst()]
		capped := burstAtkCap[c.TalentLvlBurst()]
		mult := 1.0
		if c.Base.Cons >= 1 {
			mult += c1GuardMult
		}
		c.burstAtk = min(atk*ratio, capped) * mult
		c.Core.Log.NewEvent("danica: enhanced Royal Guard team ATK", glog.LogCharacterEvent, c.Index()).
			Write("danica_atk", atk).Write("bonus", c.burstAtk)
	}
	c.burstActive = enabled
	c.Core.Tasks.Add(func() { c.burstUpdate(src) }, burstPoll)
}

func (c *char) endBurst() {
	if c.Core.F < c.burstEnd {
		c.burstEnd = c.Core.F
		c.burstSrc++
		c.burstActive = false
		c.starMode = false
	}
}

func (c *char) burstInit() {
	m := make([]float64, attributes.EndStatType)
	for _, char := range c.Core.Player.Chars() {
		char.AddStatMod(character.StatMod{
			Base:         modifier.NewBase(burstTeamAtkKey, -1),
			AffectedStat: attributes.ATK,
			Amount: func() []float64 {
				if !c.burstActive || !c.alive() || !c.guard || c.Core.F >= c.burstEnd {
					return nil
				}
				m[attributes.ATK] = c.burstAtk
				return m
			},
		})
	}
}
