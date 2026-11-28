// solve.js — a faster drop-in for makefun-diff 1.0.0.
//
// Same answer as makefun-diff 1.0.0's diffPatch for every input, computed
// with an integer-interned, typed-array Myers search instead of jsdiff's
// object-per-step paths. The search rule is makefun-diff's own rule, kept
// exactly: common prefix, then common suffix, then Myers's greedy search
// from the first lines, deletion preferred when a deletion and an insertion
// reach the same point, no move past either text's end, no edge pruning,
// every equal run followed as far as it goes; the first path to reach both
// ends is the script. The patch is formatted exactly as makefun-diff's.

const FORMAT = 'makefun-diff/1';
const CONTEXT = 3;
const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

/** A text's lines, each with its "\n" (the last one without, when the text does not end in one). */
function tokenize(text) {
  const parts = text.split('\n');
  const lines = new Array(parts.length);
  const last = parts.length - 1;
  for (let i = 0; i < last; i++) lines[i] = parts[i] + '\n';
  if (parts[last] !== '') lines[last] = parts[last];
  else lines.length = last;
  return lines;
}

/**
 * The edit runs of the middle slice A[0..N) into B[0..M), as [kind, count]
 * pairs in order (kind 0 keep, 1 delete, 2 insert), following makefun-diff's
 * rule exactly. A and B hold interned line ids, so equality is an int compare.
 */
function myersRuns(A, B, N, M) {
  if (N === 0 && M === 0) return [];
  // Vs[d] is the Int32Array of post-snake old-line counts plus one for each
  // diagonal k in [-d, d] step 2, at index k + d; 0 means no path on that
  // diagonal (a fresh Int32Array is already zeroed, so no fill is needed).
  // Storing x + 1 keeps 0 free as the "no path" marker.
  const Vs = [];
  let v0 = new Int32Array(1);
  let x = 0;
  while (x < N && x < M && A[x] === B[x]) x++;
  v0[0] = x + 1;
  Vs.push(v0);
  if (x >= N && x >= M) return x > 0 ? [[KEEP, x]] : [];
  let D = -1;
  let kFinal = 0;
  outer:
  for (let d = 1; d <= N + M; d++) {
    const v = new Int32Array(2 * d + 1);
    const vp = Vs[d - 1];
    const vpLen = vp.length;
    // k runs -d..d step 2; the deletion parent sits at vp index k+d-2 and the
    // insertion parent at vp index k+d, both advancing by 2 per step.
    let iD = -4;
    let iI = -2;
    for (let k = -d; k <= d; k += 2) {
      iD += 2;
      iI += 2;
      let s1 = 0;
      let canDel = false;
      if (iD >= 0 && iD < vpLen) {
        s1 = vp[iD];
        if (s1 !== 0 && s1 <= N) canDel = true;
      }
      let s2 = 0;
      let canIns = false;
      if (iI >= 0 && iI < vpLen) {
        s2 = vp[iI];
        if (s2 !== 0 && s2 - k - 2 < M) canIns = true;
      }
      if (!canDel && !canIns) continue;
      // makefun-diff's tie-break: the candidate further into the old text,
      // and the deletion when both reach the same point. byDeletion is the
      // deletion's old count (s1 - 1), byInsertion the insertion's old count
      // minus one (s2 - 2); deletion wins when s1 - 1 >= s2 - 2, i.e. s1 + 1 >= s2.
      let xp;
      if (canDel && (!canIns || s1 + 1 >= s2)) xp = s1;
      else xp = s2 - 1;
      let yp = xp - k;
      // The snake: every equal line as far as it goes.
      while (xp < N && yp < M && A[xp] === B[yp]) { xp++; yp++; }
      v[k + d] = xp + 1;
      if (xp >= N && yp >= M) { D = d; kFinal = k; break outer; }
    }
    Vs.push(v);
  }
  if (D < 0) throw new Error('diff: the search ended without reaching both ends');
  // Backtrack from (D, kFinal), re-applying the same move rule at each step.
  const rev = []; // [kind, count] in reverse order
  let k = kFinal;
  x = N;
  for (let d = D; d >= 1; d--) {
    const vp = Vs[d - 1];
    const vpLen = vp.length;
    const iD = (k - 1) + (d - 1);
    const iI = (k + 1) + (d - 1);
    let s1 = 0;
    let canDel = false;
    if (iD >= 0 && iD < vpLen) {
      s1 = vp[iD];
      if (s1 !== 0 && s1 <= N) canDel = true;
    }
    let s2 = 0;
    let canIns = false;
    if (iI >= 0 && iI < vpLen) {
      s2 = vp[iI];
      if (s2 !== 0 && s2 - k - 2 < M) canIns = true;
    }
    let kind;
    let xPre;
    let xBefore;
    if (canDel && (!canIns || s1 + 1 >= s2)) {
      kind = DELETE;
      xBefore = s1 - 1;
      xPre = s1;
      k = k - 1;
    } else {
      kind = INSERT;
      xBefore = s2 - 1;
      xPre = s2 - 1;
      k = k + 1;
    }
    const snake = x - xPre;
    if (snake > 0) rev.push([KEEP, snake]);
    rev.push([kind, 1]);
    x = xBefore;
  }
  if (x > 0) rev.push([KEEP, x]);
  // Reverse and merge adjacent runs of one kind.
  const runs = [];
  for (let i = rev.length - 1; i >= 0; i--) {
    const [kind, count] = rev[i];
    const last = runs.length > 0 ? runs[runs.length - 1] : null;
    if (last !== null && last[0] === kind) last[1] += count;
    else runs.push([kind, count]);
  }
  return runs;
}

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, line) {
  return line.endsWith('\n') ? op + line : op + line + '\n%\n';
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const a = tokenize(input.old);
  const b = tokenize(input.new);
  const n = a.length;
  const m = b.length;
  // Intern every distinct line to an integer id; the diff core then compares ints.
  const ids = new Map();
  const ai = new Int32Array(n);
  const bi = new Int32Array(m);
  let next = 0;
  for (let i = 0; i < n; i++) {
    let id = ids.get(a[i]);
    if (id === undefined) { id = next++; ids.set(a[i], id); }
    ai[i] = id;
  }
  for (let j = 0; j < m; j++) {
    let id = ids.get(b[j]);
    if (id === undefined) { id = next++; ids.set(b[j], id); }
    bi[j] = id;
  }
  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && ai[prefix] === bi[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && ai[n - 1 - suffix] === bi[m - 1 - suffix]) suffix++;
  const N = n - prefix - suffix;
  const M = m - prefix - suffix;
  const mid = myersRuns(ai.subarray(prefix, n - suffix), bi.subarray(prefix, m - suffix), N, M);
  const runs = [];
  if (prefix > 0) runs.push([KEEP, prefix]);
  for (const r of mid) {
    const last = runs.length > 0 ? runs[runs.length - 1] : null;
    if (last !== null && last[0] === r[0]) last[1] += r[1];
    else runs.push([r[0], r[1]]);
  }
  if (suffix > 0) {
    const last = runs.length > 0 ? runs[runs.length - 1] : null;
    if (last !== null && last[0] === KEEP) last[1] += suffix;
    else runs.push([KEEP, suffix]);
  }

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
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
    let c = changes.length > 0 ? changes[changes.length - 1] : undefined;
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (kind === DELETE) {
      c.dels += count;
      o += count;
      deleted += count;
    } else {
      c.ins += count;
      p += count;
      inserted += count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks.length > 0 ? hunks[hunks.length - 1] : undefined;
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written('=', a[at]));
      for (let i = 0; i < c.dels; i++) out.push(written('-', a[c.o + i]));
      for (let i = 0; i < c.ins; i++) out.push(written('+', b[c.p + i]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', a[at]));
  }
  return out.join('');
}
