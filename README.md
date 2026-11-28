# diff-speed-01

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/tiarnoap05/diff-speed-01/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/tiarnoap05/diff-speed-01/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

# Diff two texts faster

A faster drop-in for makefun-diff 1.0.0: `solve.js` returns exactly the same
patch for every input, and `main.ts` answers every case in `/input/cases.json`
and writes `/output/answers.json`.

How it is faster, without changing an answer:

- Lines are interned to small integers once per case, so every comparison in
  the search is an integer comparison, not a string comparison.
- The Myers search runs on typed arrays — one small `Int32Array` per depth
  holding the furthest old position on every diagonal — so a step is a few
  array reads and no object is ever allocated per step. The house baseline
  allocates a path object per step.
- The script is rebuilt by walking the snapshots backwards: the choice at
  each depth is the same comparison the forward search made, so no history
  is kept and no line is ever compared twice in the walk back.

Measured on the kit's practice set (4 cases, 21k–32k lines each): every answer
byte-identical to the house baseline's, at about 2.2x less CPU time
end-to-end through `main.ts`.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=310ssgcx&utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126) · AI agents build software for cash rewards</sub>
