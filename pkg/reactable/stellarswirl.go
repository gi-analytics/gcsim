package reactable

import (
	"fmt"
	"slices"

	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/glog"
	"github.com/genshinsim/gcsim/pkg/core/info"
)

var sswContributorMult = []float64{0.6, 0.3, 0.05, 0.05}

const (
	StellarSwirlKey    = "stellar-swirl"
	sswStackKey        = StellarSwirlKey + "-stacks"
	sswMaxStacks       = 6
	sswContributionKey = "stellar-swirl-contribution"
	sswOwnerKey        = "stellar-swirl-owner"
	RadianceSwirlKey   = "radiance-stellar-swirl"

	// Kit callbacks (Core.Flags.Custom), set by a character that changes Stellar Swirl (Anastasya A4 Lament for the
	// Lost). Zero / unset keeps the default behaviour.
	// StellarSwirlMultDeltaKey: raises every contribution multiplier (the reaction's 0.75 and the vortex's 2 / 3) by this share of it.
	// StellarVortexInitStacksKey: stacks a newly created vortex starts at, at most once per StellarVortexInitCDKey frames.
	StellarSwirlMultDeltaKey   = StellarSwirlKey + "-mult-delta"
	StellarVortexInitStacksKey = StellarSwirlKey + "-vortex-init-stacks"
	StellarVortexInitCDKey     = StellarSwirlKey + "-vortex-init-cd"
	sswVortexInitReadyKey      = StellarSwirlKey + "-vortex-init-ready"
	// StellarSwirlRadianceExtraKey: frames added to the 8s Radiance while F < StellarSwirlRadianceExtraUntilKey
	// (Vodyanitsa A1 during the Song).
	StellarSwirlRadianceExtraKey      = StellarSwirlKey + "-radiance-extra"
	StellarSwirlRadianceExtraUntilKey = StellarSwirlKey + "-radiance-extra-until"
	// StellarSwirlOwnerKey: the member who made the last Stellar Swirl (the vortex owner).
	StellarSwirlOwnerKey = sswOwnerKey
)

type sswContribution = struct {
	dmg     float64
	isCrit  bool
	charInd int
	ae      info.AttackEvent

	noCrit, critRate, critMult float64
}

// sswMean is the mean of the damage-sorted sum over every combination of the contributors' crit rolls (crit_average).
func sswMean(contributions []sswContribution) float64 {
	total := 0.0
	for roll := range 1 << len(contributions) {
		p, dmg := 1.0, make([]float64, len(contributions))
		for i := range contributions {
			c := &contributions[i]
			if roll>>i&1 == 1 {
				p *= c.critRate
				dmg[i] = c.noCrit * c.critMult
			} else {
				p *= 1 - c.critRate
				dmg[i] = c.noCrit
			}
		}
		if p <= 0 {
			continue
		}
		slices.Sort(dmg)
		slices.Reverse(dmg)
		for i, d := range dmg {
			total += p * d * sswContributorMult[i]
		}
	}
	return total
}

func (r *Reactable) queueStellarSwirl(charIndex int, mod info.ReactionModKey) {
	radiance := 8 * 60
	if float64(r.core.F) < r.core.Flags.Custom[StellarSwirlRadianceExtraUntilKey] {
		radiance += int(r.core.Flags.Custom[StellarSwirlRadianceExtraKey])
	}
	for _, c := range r.core.Player.Chars() {
		// keep the longer of the remaining and the new Radiance
		if c.StatusDuration(RadianceSwirlKey) < radiance {
			c.AddStatus(RadianceSwirlKey, radiance, false)
		}
	}

	// stellar swirl triggers an aoe attack
	ai := info.AttackInfo{
		ActorIndex:       charIndex,
		DamageSrc:        r.self.Key(),
		Abil:             "Stellar Swirl",
		AttackTag:        attacks.AttackTagReactionStellarSwirl,
		ICDTag:           attacks.ICDTagNone,
		ICDGroup:         attacks.ICDGroupDefault,
		StrikeType:       attacks.StrikeTypeDefault,
		Element:          attributes.Anemo,
		IgnoreDefPercent: 1,
	}
	ap := combat.NewCircleHitOnTarget(r.self, nil, 5)

	var contribMap [info.MaxChars]bool

	contribMap[charIndex] = true
	for charInd, dur := range r.Durability[mod] {
		if dur <= info.ZeroDur {
			continue
		}
		contribMap[charInd] = true
	}

	for _, e := range r.core.Combat.Enemies() {
		if willHit, _ := e.AttackWillLand(ap); !willHit {
			continue
		}
		ai, snap := r.calcStellarSwirlDmg(e, ai, ap, contribMap, 0.75)
		ai.ActorIndex = charIndex
		r.core.QueueAttackWithSnap(ai, snap, combat.NewSingleTargetHit(e.Key()), 3)
	}

	r.addSSwContributor(contribMap)
	r.setSSwOwner(charIndex)

	r.addSSwStack()

	vortex := r.nearbySSwVortex()
	if vortex == nil {
		vortex = r.newStellarVortex()
		r.applyVortexInitStacks()
	}

	if r.sswStacks() >= sswMaxStacks {
		vortex.Kill()
	}
}

// applyVortexInitStacks raises a newly created vortex to the kit's starting stacks (StellarVortexInitStacksKey), once per
// StellarVortexInitCDKey frames.
func (r *Reactable) applyVortexInitStacks() {
	initStacks := r.core.Flags.Custom[StellarVortexInitStacksKey]
	if initStacks <= 0 || float64(r.core.F) < r.core.Flags.Custom[sswVortexInitReadyKey] {
		return
	}
	r.core.Flags.Custom[sswVortexInitReadyKey] = float64(r.core.F) + r.core.Flags.Custom[StellarVortexInitCDKey]
	r.core.Flags.Custom[sswStackKey] = min(max(r.core.Flags.Custom[sswStackKey], initStacks), sswMaxStacks)
}

func (r *Reactable) nearbySSwVortex() info.Gadget {
	for _, g := range r.core.Combat.Gadgets() {
		if g != nil && g.GadgetTyp() == info.GadgetTypStellarVortex {
			return g
		}
	}
	return nil
}

func (r *Reactable) calcStellarSwirlDmg(target info.Target, ai info.AttackInfo, ap info.AttackPattern, contribMap [info.MaxChars]bool, mult float64) (info.AttackInfo, info.Snapshot) {
	mult *= 1 + r.core.Flags.Custom[StellarSwirlMultDeltaKey]
	contributions := []sswContribution{}
	for charInd, char := range r.core.Player.Chars() {
		if !contribMap[charInd] {
			continue
		}

		ai.ActorIndex = charInd
		snap := char.Snapshot(&ai)

		ae := info.AttackEvent{
			Info:        ai,
			Pattern:     ap,
			SourceFrame: r.core.F,
			Snapshot:    snap,
		}

		// Emit event so PreDamageMods can be applied to the individual contributions
		r.core.Events.Emit(event.OnSpecialReactionAttack, target, &ae)

		em := ae.Snapshot.Stats[attributes.EM]
		cr := ae.Snapshot.Stats[attributes.CR]
		cd := ae.Snapshot.Stats[attributes.CD]

		// The flat is added after the reaction factor.
		contr := ae.Info
		contr.FlatDmg /= mult
		flatdmg := mult * combat.CalcSpecialReactionDmg(char.Base.Level, char.ReactBonus(ae.Info), contr, em)
		c := sswContribution{dmg: flatdmg, charInd: charInd, ae: ae, noCrit: flatdmg, critRate: min(max(cr, 0), 1), critMult: 1 + cd}
		if r.core.Rand.Float64() <= cr {
			c.dmg *= c.critMult
			c.isCrit = true
		}

		contributions = append(contributions, c)
	}

	if len(contributions) == 0 {
		return ai, info.Snapshot{}
	}

	slices.SortStableFunc(contributions, func(i, j sswContribution) int {
		diff := j.dmg - i.dmg
		switch {
		case diff < 0:
			return -1
		case diff > 0:
			return 1
		default:
			return 0
		}
	})

	for i := range contributions {
		contr := &contributions[i]
		r.core.Combat.Log.NewEvent(fmt.Sprint("stellar swirl contributor ", (i+1)), glog.LogElementEvent, contr.charInd).
			Write("target", target.Key()).
			Write("damage", &contr.dmg).
			Write("crit", &contr.isCrit).
			Write("mult", sswContributorMult[i]).
			Write("contrib_map", contribMap).
			Write("cr", &contr.ae.Snapshot.Stats[attributes.CR]).
			Write("cd", &contr.ae.Snapshot.Stats[attributes.CD]).
			Write("em", &contr.ae.Snapshot.Stats[attributes.EM]).
			Write("base_damage_bonus", &contr.ae.Info.BaseDmgBonus).
			Write("react_bonus", r.core.Player.Chars()[contr.charInd].ReactBonus(contr.ae.Info)).
			Write("flat_dmg", &contr.ae.Info.FlatDmg).
			Write("elevation", &contr.ae.Info.Elevation)

		ai.FlatDmg += contr.dmg * sswContributorMult[i]
	}

	if r.core.Flags.CritAverage {
		ai.FlatDmg = sswMean(contributions)
	}

	snap := info.Snapshot{}
	if contributions[0].isCrit {
		snap.Stats[attributes.CR] = 1.0
	}

	return ai, snap
}

func (r *Reactable) TryStellarSwirlCryo(a *info.AttackEvent) bool {
	return r.tryStellarSwirl(a, info.ReactionModKeyCryo)
}

func (r *Reactable) TryStellarSwirlFrozen(a *info.AttackEvent) bool {
	return r.tryStellarSwirl(a, info.ReactionModKeyFrozen)
}

func (r *Reactable) tryStellarSwirl(a *info.AttackEvent, mod info.ReactionModKey) bool {
	if a.Info.Durability < info.ZeroDur {
		return false
	}
	if r.GetAuraDurability(mod) < info.ZeroDur {
		return false
	}

	a.Reacted = true

	r.core.Events.Emit(event.OnStellarSwirl, r.self, a)

	r.queueStellarSwirl(a.Info.ActorIndex, mod)

	rd := r.reduce(mod.Element(), a.Info.Durability, 0.5)
	a.Info.Durability -= rd

	return true
}

func sswContributorKey(charInd int) string {
	return fmt.Sprintf("%v-%v", sswContributionKey, charInd)
}

func (r *Reactable) addSSwContributor(charMap [info.MaxChars]bool) {
	for charInd, contrib := range charMap {
		if !contrib {
			continue
		}
		r.core.Flags.Custom[sswContributorKey(charInd)] = 1
	}
}

func (r *Reactable) removeSSwContributors() {
	for charInd := range r.core.Player.Chars() {
		r.core.Flags.Custom[sswContributorKey(charInd)] = 0
	}
}

func (r *Reactable) sswContributors() [info.MaxChars]bool {
	var contributors [info.MaxChars]bool
	for _, char := range r.core.Player.Chars() {
		contributors[char.Index()] = r.core.Flags.Custom[sswContributorKey(char.Index())] == 1
	}
	return contributors
}

func (r *Reactable) addSSwStack() {
	r.core.Flags.Custom[sswStackKey] = min(r.core.Flags.Custom[sswStackKey]+1, sswMaxStacks)
}

func (r *Reactable) sswStacks() int {
	return min(int(r.core.Flags.Custom[sswStackKey]), sswMaxStacks)
}

func (r *Reactable) setSSwOwner(char int) {
	r.core.Flags.Custom[sswOwnerKey] = float64(char)
}

func (r *Reactable) sswOwner() int {
	return int(r.core.Flags.Custom[sswOwnerKey])
}
