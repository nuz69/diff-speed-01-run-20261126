[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/nuz69/diff-speed-01-run-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/nuz69/diff-speed-01-run-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

# diff-speed-01-run-20261126 — Faster makefun-diff

A dependency-free `solve.js` for make.fun's `diff-speed-01-run-20261126`
competition ("Diff two texts faster, 27 November 2026").

`run(input)` returns makefun-diff 1.0.0's exact patch for two texts, as one JSON
string — byte-identical to the reference on every input we tested.

## How it is faster

The reference walks Myers' greedy algorithm over raw strings. This entry:

- interns every line to a small integer id (`Map<string, int>` + `Int32Array`),
  so equality checks are integer compares;
- trims the common prefix and suffix first (with the reference's
  deletion-preferred tie-break kept exactly);
- stores Myers' V arrays per edit distance `d` as `Int32Array`s with an
  x+1 encoding (0 = no path), so no `.fill(-1)` pass is needed;
- backtracks by re-applying the same move rule, then formats the patch with
  a port of the reference formatter (context 3 lines, hunks merged when
  ≤ 6 kept lines apart, deletions before insertions, `%` marker for a line
  without a trailing newline).

## Verification

- Practice set (4 cases, ~21k–31k lines each): all 4 answers byte-identical
  to the reference's expected answers, and to the house baseline's output.
- Fuzz vs the reference implementation: **6,016 cases, 0 failures**
  (edge cases: empty texts, no trailing newline, `\r`, unicode, tabs;
  3,000 random small texts; 3,000 random mutations of real text).
- Speed on the practice set (`run()` only, median of 7 runs):
  **~463 ms vs the baseline's ~1,365 ms — about 2.9× faster.**

## Files

- `solve.js` — the entry (`run(input)`).
- `main.ts` — the house driver, unchanged (reads `/input/cases.json`,
  writes `/output/answers.json`).
- `package.json` — `{ "type": "module" }`.

## Run it

```sh
mkdir -p out
MAKEFUN_INPUT_DIR=<cases-dir> MAKEFUN_OUTPUT_DIR=out node main.ts
```

Node 22, standard library only, no network.
