package character

import (
	"fmt"
	"math"

	"github.com/genshinsim/gcsim/pkg/core/glog"
	"github.com/genshinsim/gcsim/pkg/modifier"
)

func (c *CharWrapper) QueueCharTask(f func(), delay int) {
	if delay == 0 {
		f()
		return
	}
	c.queue.Add(f, delay)
}

func (c *CharWrapper) Tick() {
	if c.frozenFrames > 0 {
		// frozen for this frame
		c.frozenFrames--
	} else {
		c.TimePassed++
	}
	c.queue.Run()
}

func (c *CharWrapper) FramePausedOnHitlag() bool {
	return c.frozenFrames > 0
}

// ApplyHitlag adds hitlag to the character for specified duration
func (c *CharWrapper) ApplyHitlag(factor, dur float64) {
	// number of frames frozen is total duration * (1 - factor)
	newHitlag := int(math.Ceil(dur * (1 - factor)))

	// TODO: this is inaccurate for overlapping hitlags of different hitlag factors
	oldFrozen := c.frozenFrames
	c.frozenFrames = max(newHitlag, c.frozenFrames)
	ext := c.frozenFrames - oldFrozen

	var logs []string
	var evt glog.Event
	if c.debug {
		logs = make([]string, 0, len(c.mods))
		evt = c.log.NewEvent(
			fmt.Sprintf("hitlag applied to char: %.3f", dur),
			glog.LogHitlagEvent, c.Index(),
		).
			Write("duration", dur).
			Write("factor", factor).
			Write("frozen_frames", c.frozenFrames).
			SetEnded(*c.f + int(math.Ceil(dur)))
	}

	for i, v := range c.mods {
		if c.hitlagExtends(v) {
			mod := c.mods[i]
			mod.Extend(mod.Key(), c.log, c.Index(), ext)
			if c.debug {
				logs = append(logs, fmt.Sprintf("%v: %v", v.Key(), v.Expiry()))
			}
		}
	}

	c.queue.Extend(ext)

	if c.debug {
		evt.Write("mods affected", logs)
	}
}

// hitlagExtends: whether hitlag that starts now extends the mod. A cooldown held as a status (AddICD) runs through its last
// frame, so hitlag on that frame still reaches it.
func (c *CharWrapper) hitlagExtends(m modifier.Mod) bool {
	if !m.AffectedByHitlag() || m.Expiry() == -1 || m.Expiry() < *c.f {
		return false
	}
	if m.Expiry() > *c.f {
		return true
	}
	s, ok := m.(*Status)
	return ok && s.cooldown
}

// ApplyTimerHitlag extends the hitlag-affected mods, statuses and queued tasks like ApplyHitlag, but does not freeze the
// running action: its frames already contain the hitlag. A character with such attacks therefore queues the parts
// of an action on the core tasks; what is left on the character's own queue are timers, such as a weapon's 10s cycle.
func (c *CharWrapper) ApplyTimerHitlag(factor, dur float64) {
	end := *c.f + int(math.Ceil(dur*(1-factor)))
	ext := end - max(*c.f, c.timerHitlagEnd)
	if ext <= 0 {
		return
	}
	c.timerHitlagEnd = end
	for i, v := range c.mods {
		if c.hitlagExtends(v) {
			c.mods[i].Extend(v.Key(), c.log, c.Index(), ext)
		}
	}
	c.queue.Extend(ext)
}
