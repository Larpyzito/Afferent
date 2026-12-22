/**
 * Turns result rows into summaries: z-scores, means and rates with 95% intervals,
 * differences between groups, and verdicts on hypotheses fixed before the run.
 */
import {BUILT_INS, expr, isTruthy, Scope, Value} from './expr';
import type {Row} from './runner';
import {seededRandom} from './runner';
import type {AnalysisBlock, Experiment} from './types';

const mean = (xs: number[]) =>
  xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN;

/** Mean with a 95% percentile bootstrap interval. */
export function bootMean(xs: number[], rand: () => number, n = 1000) {
  const draws: number[] = [];
  for (let k = 0; k < n; k++) {
    let s = 0;
    for (let i = 0; i < xs.length; i++) {
      s += xs[Math.floor(rand() * xs.length)];
    }
    draws.push(s / xs.length);
  }
  draws.sort((a, b) => a - b);
  return {
    mean: mean(xs),
    lo: draws[Math.floor(0.025 * n)],
    hi: draws[Math.min(n - 1, Math.floor(0.975 * n))],
    n: xs.length,
  };
}

/** mean(a) - mean(b) with a bootstrap interval, each group resampled on its own. */
export function bootDiff(
  a: number[],
  b: number[],
  rand: () => number,
  n = 1000,
) {
  const draws: number[] = [];
  for (let k = 0; k < n; k++) {
    let sa = 0;
    let sb = 0;
    for (let i = 0; i < a.length; i++) {
      sa += a[Math.floor(rand() * a.length)];
    }
    for (let i = 0; i < b.length; i++) {
      sb += b[Math.floor(rand() * b.length)];
    }
    draws.push(sa / a.length - sb / b.length);
  }
  draws.sort((x, y) => x - y);
  return {
    diff: mean(a) - mean(b),
    lo: draws[Math.floor(0.025 * n)],
    hi: draws[Math.min(n - 1, Math.floor(0.975 * n))],
    na: a.length,
    nb: b.length,
  };
}

const columnsOf = (rows: Row[]) => [
  ...new Set(rows.flatMap(r => Object.keys(r))),
];

const rowValue = (source: string, row: Row): Value => {
  try {
    return expr(source).evaluate({...row, row} as Scope, BUILT_INS);
  } catch {
    return null;
  }
};

/** Applies the z-score blocks: rows as they are shown and exported. */
export function transformRows(exp: Experiment, rows: Row[]): Row[] {
  let out = rows;
  for (const block of exp.analysis ?? []) {
    if (block.type !== 'zscore') {
      continue;
    }
    const cols = expr(block.columns).evaluate(
      {columns: columnsOf(out)},
      BUILT_INS,
    );
    if (!Array.isArray(cols)) {
      continue;
    }
    const stats = new Map<string, {center: number; spread: number}>();
    for (const c of cols.map(String)) {
      const xs = out
        .map(r => r[c])
        .filter((x): x is number => typeof x === 'number');
      if (!xs.length) {
        continue;
      }
      let center = 0;
      for (const x of xs) {
        center += x;
      }
      center /= xs.length;
      let v = 0;
      for (const x of xs) {
        v += (x - center) * (x - center);
      }
      stats.set(c, {center, spread: Math.sqrt(v / xs.length)});
    }
    out = out.map(r => {
      const next: Row = {};
      for (const [k, x] of Object.entries(r)) {
        const s = stats.get(k);
        if (s && typeof x === 'number') {
          if (!block.replace) {
            next[k] = x;
          }
          next[`${k}_z`] = Number(
            ((x - s.center) / (s.spread + 1e-8)).toFixed(4),
          );
        } else {
          next[k] = x;
        }
      }
      return next;
    });
  }
  return out;
}

const f2 = (x: number) => (Number.isFinite(x) ? x.toFixed(2) : '–');
const signed = (x: number) => `${x >= 0 ? '+' : ''}${f2(x)}`;

export interface AnalysisResult {
  /** Values hypotheses can read, by block name. */
  values: Record<string, Value>;
  lines: string[];
  verdicts: Array<{
    id: string;
    statement: string;
    verdict: 'supported' | 'not supported' | 'not checked';
    note?: string;
  }>;
}

function runBlock(block: AnalysisBlock, rows: Row[], rand: () => number) {
  const lines: string[] = [];
  let value: Value = null;
  if (block.type === 'mean' || block.type === 'rate') {
    const kept = block.where
      ? rows.filter(r => isTruthy(rowValue(block.where!, r)))
      : rows;
    const groups = new Map<string, number[]>();
    for (const r of kept) {
      const key =
        (block.by ?? []).map(c => String(r[c] ?? '')).join(' · ') || 'all';
      const v = rowValue(block.value, r);
      const x =
        block.type === 'rate'
          ? isTruthy(v)
            ? 1
            : 0
          : typeof v === 'number'
            ? v
            : NaN;
      if (!Number.isNaN(x)) {
        groups.set(key, [...(groups.get(key) ?? []), x]);
      }
    }
    const out: Record<string, Value> = {};
    for (const [key, xs] of groups) {
      const b = bootMean(xs, rand);
      out[key] = b;
      lines.push(
        block.type === 'rate'
          ? `${block.name}, ${key}: ${Math.round(b.mean * 100)}% [${Math.round(b.lo * 100)}, ${Math.round(b.hi * 100)}] of ${b.n}`
          : `${block.name}, ${key}: ${signed(b.mean)} [${f2(b.lo)}, ${f2(b.hi)}], ${b.n} rows`,
      );
    }
    value = block.by?.length ? out : (out.all ?? null);
  } else if (block.type === 'difference') {
    const pick = (cond: string) =>
      rows
        .filter(r => isTruthy(rowValue(cond, r)))
        .map(r => rowValue(block.value, r))
        .filter((x): x is number => typeof x === 'number');
    const a = pick(block.a);
    const b = pick(block.b);
    if (a.length && b.length) {
      const d = bootDiff(a, b, rand);
      value = d;
      lines.push(
        `${block.name}: ${signed(d.diff)} [${f2(d.lo)}, ${f2(d.hi)}] (${d.na} vs ${d.nb} rows)`,
      );
    } else {
      lines.push(`${block.name}: not enough rows yet`);
    }
  }
  return {value, lines};
}

/** Every analysis block and hypothesis, over the rows of one run. */
export function analyse(exp: Experiment, rows: Row[]): AnalysisResult {
  const shown = transformRows(exp, rows);
  const rand = seededRandom(exp.seed);
  const values: Record<string, Value> = {};
  const lines: string[] = [];
  for (const block of exp.analysis ?? []) {
    if (block.type === 'zscore') {
      continue;
    }
    const r = runBlock(block, shown, rand);
    values[block.name] = r.value;
    lines.push(...r.lines);
  }
  const verdicts = (exp.hypotheses ?? []).map(h => {
    try {
      const ok = isTruthy(expr(h.rule).evaluate(values, BUILT_INS));
      return {
        id: h.id,
        statement: h.statement,
        verdict: ok ? ('supported' as const) : ('not supported' as const),
      };
    } catch (e) {
      return {
        id: h.id,
        statement: h.statement,
        verdict: 'not checked' as const,
        note: (e as Error).message,
      };
    }
  });
  return {values, lines, verdicts};
}
