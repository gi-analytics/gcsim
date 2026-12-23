package reactable_test

import (
	"math"
	"testing"

	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/enemy"
)

func TestQuicken(t *testing.T) {
	c, _ := makeCore(1)
	err := c.Init()
	if err != nil {
		t.Errorf("error initializing core: %v", err)
		t.FailNow()
	}
	c.QueueAttackEvent(&info.AttackEvent{
		Info: info.AttackInfo{
			Element:    attributes.Dendro,
			Durability: 25,
		},
		Pattern: combat.NewCircleHitOnTarget(info.Point{}, nil, 100),
	}, 0)
	advanceCoreFrame(c)
	c.QueueAttackEvent(&info.AttackEvent{
		Info: info.AttackInfo{
			Element:    attributes.Electro,
			Durability: 25,
		},
		Pattern: combat.NewCircleHitOnTarget(info.Point{}, nil, 100),
	}, 0)
	advanceCoreFrame(c)

	// the hits land between two frames and leave their element at once: 1f of Dendro decay, then 1f of Quicken decay
	trg := c.Combat.Enemies()[0].(*enemy.Enemy)
	if math.Abs(float64(trg.GetAuraDurability(info.ReactionModKeyQuicken))-19.931614) > 0.000001 {
		t.Errorf(
			"expected quicken=%v, got quicken=%v",
			19.931614,
			trg.GetAuraDurability(info.ReactionModKeyQuicken),
		)
	}
	if trg.AuraContains(attributes.Dendro, attributes.Electro) {
		t.Error("expecting target to not contain any remaining dendro or electro aura")
	}
}

func TestElectroDoesNotReduceQuicken(t *testing.T) {
	c, _ := makeCore(1)
	err := c.Init()
	if err != nil {
		t.Errorf("error initializing core: %v", err)
		t.FailNow()
	}
	c.QueueAttackEvent(&info.AttackEvent{
		Info: info.AttackInfo{
			Element:    attributes.Dendro,
			Durability: 25,
		},
		Pattern: combat.NewCircleHitOnTarget(info.Point{}, nil, 100),
	}, 0)
	advanceCoreFrame(c)
	c.QueueAttackEvent(&info.AttackEvent{
		Info: info.AttackInfo{
			Element:    attributes.Electro,
			Durability: 25,
		},
		Pattern: combat.NewCircleHitOnTarget(info.Point{}, nil, 100),
	}, 0)
	advanceCoreFrame(c)
	c.QueueAttackEvent(&info.AttackEvent{
		Info: info.AttackInfo{
			Element:    attributes.Electro,
			Durability: 25,
		},
		Pattern: combat.NewCircleHitOnTarget(info.Point{}, nil, 100),
	}, 0)
	advanceCoreFrame(c)

	trg := c.Combat.Enemies()[0].(*enemy.Enemy)
	if math.Abs(float64(trg.GetAuraDurability(info.ReactionModKeyQuicken))-19.898316) > 0.000001 { // 1f of Dendro decay, 2f of Quicken decay
		t.Errorf(
			"expected electro attack to not consume quicken aura, got quicken=%v",
			trg.GetAuraDurability(info.ReactionModKeyQuicken),
		)
	}
	if math.Abs(float64(trg.GetAuraDurability(info.ReactionModKeyElectro))-19.964912) > 0.000001 { // 1f decay
		t.Errorf(
			"expected electro attack to not reduce, got electro=%v", trg.GetAuraDurability(info.ReactionModKeyElectro))
	}
}
