// Package script_test plays whole configs.
package script_test

import (
	"encoding/json"
	"fmt"
	"reflect"
	"strings"
	"testing"

	"github.com/genshinsim/gcsim/pkg/simulator"
)

type entry struct {
	Msg   string `json:"msg"`
	Frame int    `json:"frame"`
	Event string `json:"event"`
}

// play runs a script once and returns the frame of every executed action (swaps and waits left out).
func play(t *testing.T, script string) ([]string, []entry) {
	t.Helper()
	cfg := `options iteration=1 duration=12 swap_delay=12 crit_average=true;
target lvl=100 resist=0.1 radius=2 pos=0,2.4;
sucrose char lvl=90/90 cons=0 talent=9,9,9;
sucrose add weapon="apprenticesnotes" refine=1 lvl=90/90;
xiangling char lvl=90/90 cons=0 talent=9,9,9;
xiangling add weapon="beginnersprotector" refine=1 lvl=90/90;
active sucrose;
fn at(i, n) { let d = n - f(); if d > 0 { print("at ", i, " ", d); wait(d); } return 0; }
` + script
	sample, err := simulator.GenerateSampleWithSeed(cfg, 1, simulator.Options{})
	if err != nil {
		t.Fatal(err)
	}
	raw, err := json.Marshal(sample)
	if err != nil {
		t.Fatal(err)
	}
	var logs struct {
		Logs []entry `json:"logs"`
	}
	if err := json.Unmarshal(raw, &logs); err != nil {
		t.Fatal(err)
	}
	var out []string
	for _, l := range logs.Logs {
		if l.Event != "action" || !strings.HasPrefix(l.Msg, "executed ") || strings.HasPrefix(l.Msg, "executed swap") || strings.Contains(l.Msg, "wait") {
			continue
		}
		out = append(out, fmt.Sprintf("%d %s", l.Frame, strings.TrimPrefix(l.Msg, "executed ")))
	}
	return out, logs.Logs
}

// A script can hold every action for a frame: wait(n - f()) before it. The action then starts exactly on n when it is ready by then,
// a swap to another character takes the 12f before it, and an action that needs longer starts as soon as it can. The same turn
// with those waits written out plays on the same frames.
func TestActionsHeldForAFrame(t *testing.T) {
	got, logs := play(t, "at(0, 1);\nsucrose skill;\nat(1, 80);\nsucrose dash;\nat(2, 82);\nsucrose attack;\nat(3, 188);\nxiangling skill;\nat(4, 260);\nxiangling attack;\n")
	starts := make([]int, len(got))
	for i, x := range got {
		if _, err := fmt.Sscanf(x, "%d", &starts[i]); err != nil {
			t.Fatal(err)
		}
	}
	if len(starts) != 5 || starts[0] != 1 || starts[1] != 80 || starts[2] <= 82 || starts[3] != 200 || starts[4] != 260 {
		t.Fatalf("starts %v, want 1, 80, after 82 (the dash is longer), 200, 260", got)
	}
	var plain strings.Builder
	acts := []string{"sucrose skill;", "sucrose dash;", "sucrose attack;", "xiangling skill;", "xiangling attack;"}
	waits := map[int]int{}
	for _, l := range logs {
		var i, d int
		if n, _ := fmt.Sscanf(l.Msg, "at %d %d", &i, &d); n == 2 && l.Event == "user" {
			waits[i] = d
		}
	}
	for i, a := range acts {
		if d := waits[i]; d > 0 {
			fmt.Fprintf(&plain, "wait(%d);\n", d)
		}
		plain.WriteString(a + "\n")
	}
	again, _ := play(t, plain.String())
	if !reflect.DeepEqual(got, again) {
		t.Errorf("held %v, written out %v", got, again)
	}
}
