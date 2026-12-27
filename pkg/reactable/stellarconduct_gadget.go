package reactable

import (
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/glog"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/gadget"
	"github.com/genshinsim/gcsim/pkg/modifier"
)

const (
	PolestarFieldStacksKey = PolestarFieldKey + "-stacks"
	sscRecordKey           = PolestarFieldKey + "-recorded"
	sscFieldDur            = 6 * 60
	sscStackICDKey         = PolestarFieldKey + "-icd"
	sscStackICDDur         = 0.1 * 60
	sscMaxStacks           = 12
	sscThinkInterval       = 4 * 60
	// Statuses and mods still count on their last frame, so the durations below are one frame short of the ability's.
	sscBuffDur          = 5*60 - 1         // 5s, re-attached on each 4s grant
	sscShredDur         = sscThinkInterval // ends one frame after the next grant, so it never lapses in between
	sscRadianceDur      = 2*60 - 1         // the debuff that carries Radiance
	sscRadianceInterval = 60

	// Kit callbacks (Core.Flags.Custom), set by a character that changes how the field grants its buff (Anastasya A4
	// Lament for the Lost). Zero / unset keeps the default behaviour above.
	// PolestarInitStacksKey: stacks granted at once when a reaction creates the field (instead of the stored count).
	// PolestarExtraStacksKey: added to the stored count at every later grant (cap 12).
	// PolestarBuffDurKey: buff and Physical shred duration in frames (instead of 5s / sscShredDur).
	PolestarInitStacksKey  = PolestarFieldKey + "-init-stacks"
	PolestarExtraStacksKey = PolestarFieldKey + "-extra-stacks"
	PolestarBuffDurKey     = PolestarFieldKey + "-buff-dur"
)

var stellarConductBuff = []float64{
	0.2,
	0.29,
	0.3,
	0.31,
	0.32,
	0.33,
	0.34,
	0.35,
	0.36,
	0.37,
	0.38,
	0.39,
	0.4,
}

type PolestarField struct {
	*gadget.Gadget
	mCryo     []float64
	mElectro  []float64
	fieldArea info.AttackPattern
	age       int
}

func newPolestarField(c *core.Core) *PolestarField {
	p := &PolestarField{}

	p.Gadget = gadget.New(c, c.Combat.Player().Pos(), 1, info.GadgetTypPolestarField)
	p.ThinkInterval = sscThinkInterval
	p.Duration = sscFieldDur
	p.mCryo = make([]float64, attributes.EndStatType)
	p.mElectro = make([]float64, attributes.EndStatType)
	p.OnThinkInterval = func() { p.refreshBuffs(false) }
	p.OnKill = p.end
	// A field that times out stops counting hits too (the counting listener exists only while the field is in star mode).
	p.OnExpiry = p.end
	p.fieldArea = combat.NewCircleHitOnTarget(p, nil, 15) // R15 shape for the field
	p.Core.Events.Subscribe(event.OnElementApplied, func(args ...any) {
		target := args[0].(info.Target)
		if target.Type() != info.TargettableEnemy {
			return
		}

		if !target.IsWithinArea(p.fieldArea) {
			return
		}

		ai := args[1].(*info.AttackEvent).Info

		switch ai.Element {
		case attributes.Electro:
		case attributes.Cryo:
		default:
			return
		}

		if ai.Durability <= info.ZeroDur {
			return
		}

		char := p.Core.Player.Chars()[ai.ActorIndex]
		if char.StatusIsActive(sscStackICDKey) {
			return
		}

		char.AddStatus(sscStackICDKey, sscStackICDDur, true)

		p.Core.Flags.Custom[sscRecordKey] = min(p.Core.Flags.Custom[sscRecordKey]+1, sscMaxStacks)
		p.Core.Log.NewEvent("Adding polestar field stored stacks", glog.LogElementEvent, -1).Write("new_stacks", int(p.Core.Flags.Custom[sscRecordKey]))
	}, p.subscriptionKey())

	p.applyRadiance()
	p.refreshBuffs(true)

	c.Combat.AddGadget(p)
	return p
}

func (p *PolestarField) HandleAttack(atk *info.AttackEvent) float64 { return 0 }

func (p *PolestarField) resetDuration() {
	p.Duration = sscFieldDur
}

func (p *PolestarField) subscriptionKey() string {
	return "stellarconduct-hook-" + p.Pos().String()
}

// end runs when the field times out or is killed: leaving the field applies Radiance once more. The recorded hits go
// with it (client TeamAbility_StarSuperconductor_Listen sets the count to 0 when it is removed), so the next field
// starts without stacks.
func (p *PolestarField) end() {
	p.applyRadiance()
	p.unsub()
	p.Core.Flags.Custom[sscRecordKey] = 0
}

func (p *PolestarField) applyRadiance() {
	for _, e := range p.Core.Combat.EnemiesWithinArea(p.fieldArea, nil) {
		e.AddStatus(StellarConductRadianceKey, sscRadianceDur, true)
	}
}

func (p *PolestarField) unsub() {
	p.Core.Events.Unsubscribe(event.OnElementApplied, p.subscriptionKey())
}

func (p *PolestarField) refreshBuffs(created bool) {
	oldStacks := int(p.Core.Flags.Custom[PolestarFieldStacksKey])
	newStacks := int(p.Core.Flags.Custom[sscRecordKey])
	if initStacks := int(p.Core.Flags.Custom[PolestarInitStacksKey]); initStacks > 0 {
		if created {
			newStacks = initStacks
		} else {
			newStacks = min(newStacks+int(p.Core.Flags.Custom[PolestarExtraStacksKey]), sscMaxStacks)
		}
	}
	buffDur, shredDur := sscBuffDur, sscShredDur
	if d := int(p.Core.Flags.Custom[PolestarBuffDurKey]); d > 0 {
		buffDur, shredDur = d-1, d-1
	}
	p.Core.Flags.Custom[PolestarFieldStacksKey] = float64(newStacks)
	p.Core.Flags.Custom[sscRecordKey] = 0
	p.Core.Log.NewEvent("Updating polestar field buff stacks", glog.LogElementEvent, -1).Write("old_stacks", oldStacks).Write("new_stacks", newStacks)

	for _, e := range p.Core.Combat.EnemiesWithinArea(p.fieldArea, nil) {
		e.AddResistMod(info.ResistMod{
			Base:  modifier.NewBaseWithHitlag(StellarConductShredKey, shredDur),
			Ele:   attributes.Physical,
			Value: -0.40,
		})
	}

	if !p.Core.Combat.Player().IsWithinArea(p.fieldArea) {
		return
	}
	for _, char := range p.Core.Player.Chars() {
		char.AddStatMod(character.StatMod{
			Base:         modifier.NewBaseWithHitlag(PolestarFieldKey+"-cryo", buffDur),
			AffectedStat: attributes.CryoP,
			Amount: func() []float64 {
				if !char.StatusIsActive(PolestarFieldKey) {
					return nil
				}

				buff := stellarConductBuff[newStacks]
				p.mCryo[attributes.CryoP] = buff
				return p.mCryo
			},
		})

		char.AddStatMod(character.StatMod{
			Base:         modifier.NewBaseWithHitlag(PolestarFieldKey+"-electro", buffDur),
			AffectedStat: attributes.ElectroP,
			Amount: func() []float64 {
				if !char.StatusIsActive(PolestarFieldKey) {
					return nil
				}

				buff := stellarConductBuff[newStacks]
				p.mElectro[attributes.ElectroP] = buff
				return p.mElectro
			},
		})

		char.AddStatus(PolestarFieldKey, buffDur, true)
		char.SetTag(PolestarFieldStacksKey, newStacks)
	}
}

func (p *PolestarField) Tick() {
	p.age++
	if p.age%sscRadianceInterval == 0 {
		p.applyRadiance()
	}
	p.Gadget.Tick()
}
