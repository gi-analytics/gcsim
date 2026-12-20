package characters

import (
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"testing"
)

// Not reviewed yet: files whose frame tables already hold an entry longer than the
// table's InitAbilSlice length. New files must not be added here.
var frameLengthAllowlist = map[string]bool{
	"varka/burst.go":    true, // not reviewed yet
	"varka/skill.go":    true, // not reviewed yet
	"tartaglia/walk.go": true, // not reviewed yet (walk builds its own AnimationLength)
}

var (
	initRe  = regexp.MustCompile(`^\s*(?:var\s+)?(\w+(?:\[[^\]]*\])*)\s*=\s*frames\.InitAbilSlice\((\d+)\)`)
	animRe  = regexp.MustCompile(`AnimationLength:\s*(\w+(?:\[[^\]]*\])*)\[action\.(\w+)\]`)
	entryRe = regexp.MustCompile(`^\s*(\w+(?:\[[^\]]*\])*)\[action\.(\w+)\]\s*=\s*(\d+)`)
)

// An action ends at TimePassed > AnimationLength, taken from InitAbilSlice(M), so any
// frame entry above M+1 can never be reached.
func TestFrameEntriesWithinAnimationLength(t *testing.T) {
	var bad []string
	seenAllowed := map[string]bool{}
	err := filepath.WalkDir(".", func(path string, d os.DirEntry, err error) error {
		if err != nil || d.IsDir() || !strings.HasSuffix(path, ".go") || strings.HasSuffix(path, "_test.go") {
			return err
		}
		src, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		rel := filepath.ToSlash(path)
		length := map[string]int{}
		// a table whose AnimationLength reads another action is out of scope here
		exempt := map[string]bool{}
		for _, m := range animRe.FindAllStringSubmatch(string(src), -1) {
			if m[2] != "InvalidAction" {
				exempt[m[1]] = true
			}
		}
		for i, line := range strings.Split(string(src), "\n") {
			if m := initRe.FindStringSubmatch(line); m != nil {
				length[m[1]], _ = strconv.Atoi(m[2])
				continue
			}
			m := entryRe.FindStringSubmatch(line)
			if m == nil || m[2] == "InvalidAction" {
				continue
			}
			max, ok := length[m[1]]
			if !ok || exempt[m[1]] {
				continue
			}
			if n, _ := strconv.Atoi(m[3]); n > max+1 {
				if frameLengthAllowlist[rel] {
					seenAllowed[rel] = true
					continue
				}
				bad = append(bad, fmt.Sprintf("%s:%d: %s[action.%s] = %d exceeds InitAbilSlice(%d)", rel, i+1, m[1], m[2], n, max))
			}
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	for f := range frameLengthAllowlist {
		if !seenAllowed[f] {
			t.Errorf("allowlist entry %s no longer has an offender; remove it", f)
		}
	}
	for _, b := range bad {
		t.Error(b)
	}
}
