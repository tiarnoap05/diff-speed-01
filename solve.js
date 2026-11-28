// Fast drop-in for makefun-diff 1.0.0: the same patch, less CPU.
//
// The rule, as the house baseline's header states it: a text is cut after every
// "\n" (a last line without one is a line too); the common prefix is kept, then
// the common suffix of what is left; between them Myers's greedy search runs
// from the first lines, taking on each diagonal the path furthest into the old
// text, the deletion when both reach one point, never past either text's end,
// pruning no edge diagonal, and following every run of equal lines as far as
// it goes; the first path to reach both ends is the script. The patch is the
// makefun-diff/1 header, then hunks of up to 3 kept lines around each change
// run, runs at most 6 kept lines apart sharing a hunk, deletions before
// insertions in a run, and a "%" line after a line with no newline.
//
// How this one is faster, without changing an answer:
// - Lines are interned to small integers once per case, so every comparison
//   in the search is an integer comparison, not a string comparison. A line's
//   id is its content's id doubled, plus one when it is the bare last line,
//   so a line with a newline and the same words without one stay distinct,
//   and no line string is ever built with its "\n" appended.
// - The search runs on typed arrays: one small Int32Array per depth holds the
//   furthest old position reached on every diagonal at that depth (diagonal k
//   at index k + d), so a step is a few array reads and no object is ever
//   allocated per step. The house baseline allocates a path object per step.
//   One array per depth, not one flat buffer: a flat (D+1)^2 buffer costs
//   more than the search itself in allocation and cache misses.
// - The script is rebuilt by walking the snapshots backwards: the choice at
//   depth d is the same comparison the forward search made, and the kept run
//   after it is the gap between the snapshot and the edit's position, so no
//   history is kept and no line is ever compared twice in the walk back.

const KEEP = 0;
const DEL = 1;
const INS = 2;

/**
 * A text's lines: the split pieces (each without its "\n"), the integer id of
 * each line (its content's id doubled, plus one for a bare last line), and
 * whether the text ends in a newline. The empty text has no lines.
 */
function tokenize(text, intern) {
  const parts = text.split('\n');
  const last = parts.length - 1;
  const ids = new Int32Array(parts.length);
  let count = 0;
  for (let i = 0; i < last; i++) {
    const s = parts[i];
    let id = intern.get(s);
    if (id === undefined) {
      id = intern.size;
      intern.set(s, id);
    }
    ids[count++] = id * 2;
  }
  if (parts[last] !== '') {
    const s = parts[last];
    let id = intern.get(s);
    if (id === undefined) {
      id = intern.size;
      intern.set(s, id);
    }
    ids[count++] = id * 2 + 1;
  }
  return { parts, ids: ids.subarray(0, count), endsNl: parts[last] === '' };
}

/**
 * The edit script of a into b as runs [kind, count], kind 0 kept, 1 deleted,
 * 2 inserted, in order: the greedy search of the header's rule, on the two
 * integer line arrays.
 */
function myersRuns(a, b) {
  const n = a.length;
  const m = b.length;
  if (n === 0 && m === 0) return [];
  // Snapshots: rows[d] is the furthest old position reached on every diagonal
  // at depth d, diagonal k at index k + d; -2 means no path there.
  const rows = [];
  // Depth 0: the snake from before the first line, on diagonal 0.
  let x = -1;
  let y = -1;
  while (x + 1 < n && y + 1 < m && a[x + 1] === b[y + 1]) {
    x++;
    y++;
  }
  const row0 = new Int32Array(1);
  row0[0] = x;
  rows[0] = row0;
  let D = -1;
  if (x + 1 >= n && y + 1 >= m) {
    D = 0;
  } else {
    const maxEdit = n + m;
    outer: for (let d = 1; d <= maxEdit; d++) {
      const prev = rows[d - 1];
      const cur = new Int32Array(2 * d + 1);
      rows[d] = cur;
      const twoD = 2 * d;
      // Edge diagonal k = -d: insertion only, from diagonal -d + 1 below.
      {
        const vr = prev[0];
        if (vr !== -2 && vr + d < m) {
          let xx = vr;
          let yy = xx + d;
          while (xx + 1 < n && yy + 1 < m && a[xx + 1] === b[yy + 1]) {
            xx++;
            yy++;
          }
          cur[0] = xx;
          if (xx + 1 >= n && yy + 1 >= m) {
            D = d;
            break outer;
          }
        } else {
          cur[0] = -2;
        }
      }
      // Inner diagonals: both neighbours exist below. The deletion's source
      // at this diagonal is the insertion's source at the one before it, so
      // one read carries over.
      let vd = prev[0];
      for (let idx = 2; idx < twoD; idx += 2) {
        const k = idx - d;
        const vr = prev[idx];
        const byD = vd !== -2 && vd + 1 < n ? vd + 1 : -2;
        const byI = vr !== -2 && vr - k < m ? vr : -2;
        vd = vr;
        if (byD === -2 && byI === -2) {
          cur[idx] = -2;
          continue;
        }
        // Further into the old text wins; the deletion wins a tie.
        let xx = byD >= byI ? byD : byI;
        let yy = xx - k;
        while (xx + 1 < n && yy + 1 < m && a[xx + 1] === b[yy + 1]) {
          xx++;
          yy++;
        }
        cur[idx] = xx;
        if (xx + 1 >= n && yy + 1 >= m) {
          D = d;
          break outer;
        }
      }
      // Edge diagonal k = d: deletion only, from diagonal d - 1 below, which
      // is the carried vd after the loop above.
      {
        if (vd !== -2 && vd + 1 < n) {
          let xx = vd + 1;
          let yy = xx - d;
          while (xx + 1 < n && yy + 1 < m && a[xx + 1] === b[yy + 1]) {
            xx++;
            yy++;
          }
          cur[twoD] = xx;
          if (xx + 1 >= n && yy + 1 >= m) {
            D = d;
            break outer;
          }
        } else {
          cur[twoD] = -2;
        }
      }
    }
    if (D < 0) throw new Error('makefun-diff: the search ended without reaching both ends');
  }
  // Walk the snapshots back: at depth d the kept run after the edit is the
  // gap between the snapshot and the edit's position, and the edit is the
  // same choice the forward search made from the row below.
  const rev = [];
  const push = (kind, count) => {
    const last = rev[rev.length - 1];
    if (last !== undefined && last[0] === kind) last[1] += count;
    else rev.push([kind, count]);
  };
  if (D === 0) {
    if (n > 0) push(KEEP, n);
  } else {
    let bx = n - 1;
    let by = m - 1;
    for (let d = D; d >= 1; d--) {
      const k = bx - by;
      const prev = rows[d - 1];
      const vd = k - 1 >= -(d - 1) && k - 1 <= d - 1 ? prev[(k - 1) + (d - 1)] : -2;
      const vr = k + 1 >= -(d - 1) && k + 1 <= d - 1 ? prev[(k + 1) + (d - 1)] : -2;
      const canR = vd !== -2 && vd + 1 < n;
      const canA = vr !== -2 && vr - k < m;
      const byD = canR ? vd + 1 : -2;
      const byI = canA ? vr : -2;
      const xp = byD >= byI ? byD : byI;
      const keep = bx - xp;
      if (keep > 0) push(KEEP, keep);
      if (byD >= byI) {
        push(DEL, 1);
        bx = xp - 1;
        by = xp - k;
      } else {
        push(INS, 1);
        bx = xp;
        by = xp - k - 1;
      }
    }
    const initKeep = bx + 1;
    if (initKeep > 0) push(KEEP, initKeep);
  }
  rev.reverse();
  return rev;
}

/**
 * A line as the patch writes it: its op, the line's words, a newline, and "%"
 * on a line of its own when it had none. hasNl says whether the line ends in
 * a newline in its text.
 */
function written(op, content, hasNl) {
  return hasNl ? `${op}${content}\n` : `${op}${content}\n%\n`;
}

/** The patch of the two texts from the runs of their whole line arrays. */
function renderPatch(aParts, bParts, aEndsNl, bEndsNl, n, m, runs) {
  // The change runs: each a stretch of deletions and insertions between two kept lines.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const [kind, count] of runs) {
    if (kind === KEEP) {
      o += count;
      p += count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (kind === DEL) {
      c.dels += count;
      o += count;
      deleted += count;
    } else {
      c.ins += count;
      p += count;
      inserted += count;
    }
  }
  // The hunks: change runs at most 2 * 3 kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 6) h.push(c);
    else hunks.push([c]);
  }
  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - 3);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(3, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written('=', aParts[at], at < n - 1 || aEndsNl));
      for (let i = 0; i < c.dels; i++) out.push(written('-', aParts[c.o + i], c.o + i < n - 1 || aEndsNl));
      for (let i = 0; i < c.ins; i++) out.push(written('+', bParts[c.p + i], c.p + i < m - 1 || bEndsNl));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', aParts[at], at < n - 1 || aEndsNl));
  }
  return out.join('');
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const intern = new Map();
  const A = tokenize(input.old, intern);
  const B = tokenize(input.new, intern);
  const a = A.ids;
  const b = B.ids;
  const n = a.length;
  const m = b.length;
  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;
  const midRuns = myersRuns(a.subarray(prefix, n - suffix), b.subarray(prefix, m - suffix));
  const runs = [];
  if (prefix > 0) runs.push([KEEP, prefix]);
  runs.push(...midRuns);
  if (suffix > 0) runs.push([KEEP, suffix]);
  return renderPatch(A.parts, B.parts, A.endsNl, B.endsNl, n, m, runs);
}
