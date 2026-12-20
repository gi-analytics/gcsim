// kodie-batch: a long-lived gcsim runner for search tools (kodie/tools/batch.mjs).
//
// Reads one JSON request per line on stdin, writes one JSON line per request on stdout, in order:
//
//	request:  {"id": any, "config": "<gcsl text>", "iterations"?: n, "workers"?: n, "seed"?: int64,
//	           "seeds"?: [int64...], "sample"?: bool, "full"?: bool, "timeout_ms"?: n}
//	ok:       {"id": ..., "ok": true, "ms": wall ms, "statistics": {...}, "sample_seed": "...",
//	           "sample_logs"?: [{"frame": f, "msg": "..."}]}
//	error:    {"id": ..., "ok": false, "ms": ..., "error": "<last error line>"}
//
// statistics uses the same JSON as `gcsim -out` (protojson of model.SimulationStatistics). By default it holds
// only the fields the search tools read (dps, duration, iterations, warnings, failed_actions, character_actions,
// character_dps, source_dps, damage_buckets, field_time, total_source_energy, element_dps, source_reactions,
// end_stats, total_damage); "full": true keeps every field.
// iterations/workers override the config's options. "seed" derives the per-iteration seeds deterministically
// (same seed + config + iterations = same numbers, any worker count); "seeds" gives them explicitly; neither
// = crypto-random seeds like the gcsim CLI. "sample": true also runs gcsim's one-iteration debug sample (at the
// result's sample_seed, like `gcsim -sample`) and returns its user events (print() lines) only.
//
// A config that fails to parse, run or panics yields an error line; the process keeps going. Anything gcsim
// prints goes to stderr. The first stdout line is {"ready": true, "version": "<git hash>"}.
package main

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"math/rand"
	"os"
	"runtime/debug"
	"strconv"
	"strings"
	"time"

	"github.com/genshinsim/gcsim/pkg/agg"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/gcs/ast"
	"github.com/genshinsim/gcsim/pkg/gcs/eval"
	"github.com/genshinsim/gcsim/pkg/model"
	"github.com/genshinsim/gcsim/pkg/simulation"
	"github.com/genshinsim/gcsim/pkg/simulator"
	"github.com/genshinsim/gcsim/pkg/stats"
)

type request struct {
	ID         json.RawMessage `json:"id"`
	Config     string          `json:"config"`
	Iterations int             `json:"iterations"`
	Workers    int             `json:"workers"`
	Seed       *seed           `json:"seed"`
	Seeds      []seed          `json:"seeds"`
	Sample     bool            `json:"sample"`
	Full       bool            `json:"full"`
	TimeoutMs  int             `json:"timeout_ms"`
}

// seed accepts a JSON number or a decimal string, signed or gcsim's unsigned form ("min_seed", "sample_seed"),
// so JavaScript callers can pass 64-bit seeds without losing precision.
type seed int64

func (s *seed) UnmarshalJSON(b []byte) error {
	str := strings.Trim(string(b), `"`)
	if v, err := strconv.ParseInt(str, 10, 64); err == nil {
		*s = seed(v)
		return nil
	}
	v, err := strconv.ParseUint(str, 10, 64)
	if err != nil {
		return fmt.Errorf("bad seed %s", b)
	}
	*s = seed(int64(v))
	return nil
}

type logLine struct {
	Frame any    `json:"frame"`
	Msg   string `json:"msg"`
}

type response struct {
	ID         json.RawMessage `json:"id,omitempty"`
	OK         bool            `json:"ok"`
	Ms         float64         `json:"ms"`
	Error      string          `json:"error,omitempty"`
	Statistics json.RawMessage `json:"statistics,omitempty"`
	SampleSeed string          `json:"sample_seed,omitempty"`
	SampleLogs []logLine       `json:"sample_logs,omitempty"`
}

var defWorkers = flag.Int("workers", 0, "default workers per request (0 = the config's own, gcsim default 20)")

func main() {
	flag.Parse()
	out := bufio.NewWriterSize(os.Stdout, 1<<16)
	// gcsim prints parse errors etc. with fmt.Println; keep stdout for our JSON lines only
	os.Stdout = os.Stderr
	enc := json.NewEncoder(out)
	enc.SetEscapeHTML(false)
	_ = enc.Encode(map[string]any{"ready": true, "version": simulator.Version()})
	out.Flush()

	in := bufio.NewScanner(os.Stdin)
	in.Buffer(make([]byte, 1<<20), 64<<20)
	for in.Scan() {
		line := strings.TrimSpace(in.Text())
		if line == "" {
			continue
		}
		start := time.Now()
		var req request
		var resp response
		if err := json.Unmarshal([]byte(line), &req); err != nil {
			resp = response{Error: "bad request: " + err.Error()}
		} else {
			resp = handle(&req)
			resp.ID = req.ID
		}
		resp.Ms = float64(time.Since(start).Microseconds()) / 1000
		_ = enc.Encode(&resp)
		out.Flush()
	}
}

func lastLine(err error) string {
	s := strings.TrimSpace(err.Error())
	if i := strings.LastIndex(s, "\n"); i >= 0 {
		s = strings.TrimSpace(s[i+1:])
	}
	return s
}

func handle(req *request) (resp response) {
	defer func() {
		if r := recover(); r != nil {
			resp = response{Error: fmt.Sprintf("panic: %v", r)}
			fmt.Fprintf(os.Stderr, "panic: %v\n%s\n", r, debug.Stack())
		}
	}()
	file := ast.NewFile()
	simcfg, gcsl, err := simulator.Parse(file, req.Config)
	if err != nil {
		return response{Error: lastLine(err)}
	}
	if req.Iterations > 0 {
		simcfg.Settings.Iterations = req.Iterations
	}
	if req.Workers > 0 {
		simcfg.Settings.NumberOfWorkers = req.Workers
	} else if *defWorkers > 0 {
		simcfg.Settings.NumberOfWorkers = *defWorkers
	}
	n := simcfg.Settings.Iterations
	var seeds []int64
	switch {
	case len(req.Seeds) > 0:
		for _, s := range req.Seeds {
			seeds = append(seeds, int64(s))
		}
		n = len(seeds)
		simcfg.Settings.Iterations = n
	case req.Seed != nil:
		rng := rand.New(rand.NewSource(int64(*req.Seed)))
		seeds = make([]int64, n)
		for i := range seeds {
			seeds[i] = rng.Int63()
		}
	default:
		seeds = make([]int64, n)
		for i := range seeds {
			seeds[i] = simulator.CryptoRandSeed()
		}
	}
	ctx := context.Background()
	if req.TimeoutMs > 0 {
		var cancel context.CancelFunc
		ctx, cancel = context.WithTimeout(ctx, time.Duration(req.TimeoutMs)*time.Millisecond)
		defer cancel()
	}
	res, err := runSeeds(ctx, file, req.Config, simcfg, gcsl, seeds)
	if err != nil {
		return response{Error: lastLine(err)}
	}
	if req.Seed != nil || len(req.Seeds) > 0 {
		res.SampleSeed = strconv.FormatUint(uint64(seeds[0]), 10)
	}
	st := res.Statistics
	if !req.Full {
		st = &model.SimulationStatistics{
			Iterations: st.Iterations, Duration: st.Duration, DPS: st.DPS, TotalDamage: st.TotalDamage,
			Warnings: st.Warnings, FailedActions: st.FailedActions, CharacterActions: st.CharacterActions,
			CharacterDps: st.CharacterDps, SourceDps: st.SourceDps, DamageBuckets: st.DamageBuckets,
			FieldTime: st.FieldTime, TotalSourceEnergy: st.TotalSourceEnergy, ElementDps: st.ElementDps,
			SourceReactions: st.SourceReactions, EndStats: st.EndStats,
		}
	}
	b, err := st.MarshalJSON()
	if err != nil {
		return response{Error: "marshal: " + err.Error()}
	}
	resp = response{OK: true, Statistics: b, SampleSeed: res.SampleSeed}
	if req.Sample {
		seed, _ := strconv.ParseUint(res.SampleSeed, 10, 64)
		smp, err := simulator.GenerateSampleWithSeed(req.Config, seed, simulator.Options{})
		if err != nil {
			return response{Error: "sample: " + lastLine(err)}
		}
		resp.SampleLogs = []logLine{}
		for _, l := range smp.Logs {
			m := l.AsMap()
			if m["event"] != "user" {
				continue
			}
			msg, _ := m["msg"].(string)
			resp.SampleLogs = append(resp.SampleLogs, logLine{Frame: m["frame"], Msg: msg})
		}
	}
	return resp
}

type job struct {
	i    int
	cfg  *info.ActionList
	gcsl ast.Node
}

type done struct {
	i   int
	res stats.Result
	err error
}

func one(file *ast.File, j job, seed int64) (res stats.Result, err error) {
	defer func() {
		if r := recover(); r != nil {
			err = fmt.Errorf("panic: %v", r)
		}
	}()
	c, err := simulation.NewCore(seed, false, j.cfg)
	if err != nil {
		return res, err
	}
	ev, err := eval.NewEvaluator(file, j.gcsl, c)
	if err != nil {
		return res, err
	}
	s, err := simulation.New(j.cfg, ev, c)
	if err != nil {
		return res, err
	}
	return s.Run()
}

// runSeeds is simulator.run with per-job panic recovery and results aggregated in iteration order, so a seeded
// request gives the same numbers for any worker count.
func runSeeds(ctx context.Context, file *ast.File, cfg string, simcfg *info.ActionList, gcsl ast.Node, seeds []int64) (*model.SimulationResult, error) {
	var aggregators []agg.Aggregator
	enabled := simcfg.Settings.CollectStats
	for _, a := range agg.Aggregators() {
		if len(enabled) > 0 && !contains(enabled, a.Name) {
			continue
		}
		x, err := a.New(simcfg)
		if err != nil {
			return nil, err
		}
		aggregators = append(aggregators, x)
	}
	workers := max(simcfg.Settings.NumberOfWorkers, 1)
	n := len(seeds)
	if n == 0 {
		return nil, errors.New("iterations must be > 0")
	}
	jobs := make(chan job)
	results := make(chan done, workers)
	stop := make(chan struct{})
	defer close(stop)
	go func() {
		defer close(jobs)
		for i := 0; i < n; i++ {
			select {
			case jobs <- job{i: i, cfg: simcfg.Copy(), gcsl: gcsl.Copy()}:
			case <-stop:
				return
			}
		}
	}()
	for range workers {
		go func() {
			for j := range jobs {
				r, err := one(file, j, seeds[j.i])
				select {
				case results <- done{i: j.i, res: r, err: err}:
				case <-stop:
					return
				}
			}
		}()
	}
	pending := map[int]stats.Result{}
	next := 0
	for next < n {
		select {
		case d := <-results:
			if d.err != nil {
				return nil, d.err
			}
			pending[d.i] = d.res
			for {
				r, ok := pending[next]
				if !ok {
					break
				}
				delete(pending, next)
				s := agg.Summarize(&r)
				for _, a := range aggregators {
					a.Add(&s)
				}
				next++
			}
		case <-ctx.Done():
			return nil, ctx.Err()
		}
	}
	result, err := simulator.GenerateResult(cfg, simcfg)
	if err != nil {
		return nil, err
	}
	st := &model.SimulationStatistics{}
	for _, a := range aggregators {
		a.Flush(st)
	}
	result.Statistics = st
	return result, nil
}

func contains(xs []string, x string) bool {
	for _, v := range xs {
		if v == x {
			return true
		}
	}
	return false
}
