package reactable

import (
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
)

var StellarconductMult = []float64{1, 1.45, 1.5, 1.55, 1.6, 1.65, 1.7, 1.75, 1.8, 1.85, 1.9, 1.95, 2}

const (
	PolestarFieldKey       = "polestar-field"
	StellarConductShredKey = PolestarFieldKey + "-phys-shred"
	// StellarConductRadianceKey: status on the enemies in a Polestar Field, see StellarConductRadiance.
	StellarConductRadianceKey = PolestarFieldKey + "-radiance"
	// PolestarFieldByOwnerKey: a Stellar-Conduct reaction creates no Starlight Prism, so it neither creates nor
	// refreshes a Polestar Field; the kit that sets it (Mitya: Gradient Beacons) holds the field itself through
	// HoldPolestarField / EndPolestarField.
	PolestarFieldByOwnerKey = "polestar-field-by-owner"
)

// StellarConductRadiance reports whether Radiance: Stellar-Conduct is on: while an enemy carries the field's debuff (2s,
// applied on entering the field, every 1s inside it and on leaving it). Radiance therefore
// ends 2s after the field, plus the enemy's hitlag in that tail. PolestarFieldKey on a character is the separate 5s team
// buff that owns the stacks.
func StellarConductRadiance(c *core.Core) bool {
	for _, t := range c.Combat.Enemies() {
		if e, ok := t.(info.Enemy); ok && e.StatusIsActive(StellarConductRadianceKey) {
			return true
		}
	}
	return false
}

func (r *Reactable) TryStellarConduct(a *info.AttackEvent) bool {
	if a.Info.Durability < info.ZeroDur {
		return false
	}
	// this is for non frozen one
	if r.GetAuraDurability(info.ReactionModKeyFrozen) >= info.ZeroDur {
		return false
	}
	var consumed info.Durability
	switch a.Info.Element {
	case attributes.Electro:
		if r.GetAuraDurability(info.ReactionModKeyCryo) < info.ZeroDur {
			return false
		}
		consumed = r.reduce(attributes.Cryo, a.Info.Durability, 1)
	case attributes.Cryo:
		// could be ec potentially
		if r.GetAuraDurability(info.ReactionModKeyElectro) < info.ZeroDur {
			return false
		}
		consumed = r.reduce(attributes.Electro, a.Info.Durability, 1)
	default:
		return false
	}

	a.Info.Durability -= consumed
	a.Info.Durability = max(a.Info.Durability, 0)
	a.Reacted = true
	r.queueStellarConduct(a)
	return true
}

func (r *Reactable) TryFrozenStellarConduct(a *info.AttackEvent) bool {
	if a.Info.Durability < info.ZeroDur {
		return false
	}
	// this is for frozen
	if r.GetAuraDurability(info.ReactionModKeyFrozen) < info.ZeroDur {
		return false
	}
	switch a.Info.Element {
	case attributes.Electro:
		// TODO: the assumption here is we first reduce cryo, and if there's any
		// src durability left, we reduce frozen. note that it's still only one
		// stellarconduct reaction
		a.Info.Durability -= r.reduce(attributes.Cryo, a.Info.Durability, 1)
		r.reduce(attributes.Frozen, a.Info.Durability, 1)
		a.Info.Durability = 0
		a.Reacted = true
	default:
		return false
	}

	r.queueStellarConduct(a)

	return false
}

func (r *Reactable) queueStellarConduct(a *info.AttackEvent) {
	r.core.Events.Emit(event.OnStellarConduct, r.self, a)
	if _, ok := r.core.Flags.Custom[PolestarFieldByOwnerKey]; ok {
		return
	}
	nearbyPolestarField := nearbyPolestar(r.core)
	if nearbyPolestarField == nil {
		newPolestarField(r.core)
		return
	}

	nearbyPolestarField.resetDuration()
}

func nearbyPolestar(c *core.Core) *PolestarField {
	for _, g := range c.Combat.Gadgets() {
		polestarField, ok := g.(*PolestarField)
		if !ok {
			continue
		}
		if !c.Combat.Player().IsWithinArea(polestarField.fieldArea) {
			continue
		}
		return polestarField
	}
	return nil
}

// HoldPolestarField keeps the Polestar Field around the player alive for dur more frames, creating one when there
// is none (an owner-held field, see PolestarFieldByOwnerKey).
func HoldPolestarField(c *core.Core, dur int) {
	p := nearbyPolestar(c)
	if p == nil {
		p = newPolestarField(c)
	}
	p.Duration = dur
}

// EndPolestarField removes the Polestar Field around the player, if any. Its party buffs run out on their own.
func EndPolestarField(c *core.Core) {
	if p := nearbyPolestar(c); p != nil {
		p.Kill()
	}
}
