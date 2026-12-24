package character

import (
	"testing"

	"github.com/genshinsim/gcsim/pkg/core/glog"
	"github.com/genshinsim/gcsim/pkg/core/task"
)

// A cooldown of 10 frames that starts on frame 100 is over on frame 110. Hitlag that starts on its last frame, 109, still delays it; a buff held as a
// status ends on that frame and is left alone.
func TestHitlagOnTheLastFrame(t *testing.T) {
	for name, hitlag := range map[string]func(c *CharWrapper){
		"timers only": func(c *CharWrapper) { c.ApplyTimerHitlag(0, 5) },
		"full":        func(c *CharWrapper) { c.ApplyHitlag(0, 5) },
	} {
		f := 100
		c := &CharWrapper{f: &f, log: &glog.NilLogger{}, queue: task.New(&f)}
		c.AddICD("cooldown", 10, true)
		c.AddStatus("buff", 9, true)
		f = 109
		hitlag(c)
		if f = 110; c.StatusIsActive("buff") {
			t.Errorf("%s: the buff was extended on its last frame", name)
		}
		if f = 114; !c.StatusIsActive("cooldown") {
			t.Errorf("%s: the cooldown was not extended on its last frame", name)
		}
		if f = 115; c.StatusIsActive("cooldown") {
			t.Errorf("%s: the cooldown lasts too long", name)
		}
	}
}

// A weapon that changes its buff every 10s (Forged by the Golden Melody) runs on a queued task next to a buff of the same length. Hitlag moves both, or
// the next buff starts while the last one is still up.
func TestHitlagMovesQueuedTimers(t *testing.T) {
	for name, hitlag := range map[string]func(c *CharWrapper){
		"timers only": func(c *CharWrapper) { c.ApplyTimerHitlag(0, 5) },
		"full":        func(c *CharWrapper) { c.ApplyHitlag(0, 5) },
	} {
		f, ran := 100, 0
		c := &CharWrapper{f: &f, log: &glog.NilLogger{}, queue: task.New(&f)}
		c.AddStatus("buff", 10, true)
		c.QueueCharTask(func() { ran = f }, 10)
		for f = 101; f <= 120; f++ {
			c.queue.Run()
			if f == 105 {
				hitlag(c)
			}
		}
		if ran != 115 {
			t.Errorf("%s: the timer ran on frame %d, want 115", name, ran)
		}
	}
}
