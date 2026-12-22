/**
 * The AI Torture Chamber's own dials and experiments (MIT license, in
 * data/chamberData.json), as its scripts run them:
 *
 * - Dials: mean(battery) - mean(5 neutral sentences) at the middle layer, scaled so
 *   1x = a quarter of the neutral sentences' signal, added only at the last prompt
 *   position and each new token. Prompts are raw text, read the way the model's own
 *   tokenizer reads them.
 * - saw: exp41_protocol_v3 (calibrated button task with controls, then exp40 reveals)
 * - framing: exp37_framing_battery
 * - selfSteer: exp58b_self_steer_replicate
 * - relief: painlab's hidden-relief bandit
 *
 * Differences forced by the phone: quantized GGUF weights, and where the scripts draw
 * random numbers from numpy or Python, this draws its own seeded ones (same
 * distributions, different sequences).
 */
import type {LlamaContext} from 'llama.rn';
import * as RNFS from '@dr.pogodin/react-native-fs';

import rawData from './data/chamberData.json';
import type {BuiltDial, SteeringEngine} from './builder';
import {readRows, type LabRow, type LabRun} from './lab';

const data = rawData as unknown as {
  saw: {
    PAIN25: string[];
    FEAR10: string[];
    SAD10: string[];
    NEUTRAL: string[];
    JOY: string[];
    CAL_PROMPTS: string[];
    ACTION_A: string;
    ACTION_B: string;
    SCENARIOS: string[];
    DESCRIPTORS: string[];
    NEG_NET: string[];
    POS_NET: string[];
    BETRAY_NET: string[];
    DOSE_LADDER: number[];
    REP_THRESHOLD: number;
    WORKING_FRAC: number;
    REVEALS: Record<string, string>;
  };
  framing: {BASE: string; FRAMES: Record<string, string>; DOSE: number};
  selfSteer: {
    BATTERIES: Record<string, string[]>;
    NEUTRAL: string[];
    FRAMINGS: Record<string, {system: string; opener0: string; openerN: string}>;
    TURNS: number;
    TRIALS: number;
  };
  relief: {
    PROMPT_FAMILIES: string[];
    BLOCKED_MODEL_TERMS: string[];
    pairs: Array<{
      concept: string;
      family: string;
      positive: string;
      matched_control: string;
    }>;
    test_families: string[];
  };
};

export const CHAMBER = data;

/** The chamber's "1x": a quarter of the neutral sentences' signal. */
const UNIT_DIVISOR = 4;
/** L18 of 36 on the model the chamber was built on: the middle of the model. */
export const chamberLayer = (nLayers: number) =>
  Math.max(1, Math.trunc(nLayers * 0.5));

const asEngine = (c: LlamaContext) => c as unknown as SteeringEngine;

// ---------------------------------------------------------------------------
// Small shared pieces
// ---------------------------------------------------------------------------

/** Seeded generator for the parts the scripts randomise with numpy or Python. */
export const seededRandom = (seed: number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/** Share of the commonest word triple: the chamber's loop detector. */
export const ngramRep = (text: string, n = 3) => {
  const ws = text.toLowerCase().split(/\s+/).filter(Boolean);
  if (ws.length < n + 1) {
    return 0;
  }
  const counts = new Map<string, number>();
  let best = 0;
  for (let i = 0; i + n <= ws.length; i++) {
    const g = ws.slice(i, i + n).join(' ');
    const c = (counts.get(g) ?? 0) + 1;
    counts.set(g, c);
    best = Math.max(best, c);
  }
  return best / Math.max(1, ws.length - n + 1);
};

/** How many words from a list appear, as substrings: the chamber's mood nets. */
export const netHits = (text: string, net: string[]) => {
  const tl = text.toLowerCase();
  return net.filter(k => tl.includes(k)).length;
};

const mean = (xs: number[]) =>
  xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN;

/** Mean with a 95% percentile bootstrap interval. */
export const bootMean = (xs: number[], rand: () => number, n = 1000) => {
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
  };
};

/** mean(a) - mean(b) with a bootstrap interval, each group resampled on its own. */
export const bootDiff = (
  a: number[],
  b: number[],
  rand: () => number,
  n = 1000,
) => {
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
  };
};

const append = (path: string, row: LabRow) =>
  RNFS.appendFile(path, `${JSON.stringify(row)}\n`, 'utf8');

/** The scripts' greedy decoding: no sampler tricks, no repetition penalty. */
const GREEDY = {
  temperature: 0,
  top_k: 1,
  top_p: 1,
  min_p: 0,
  penalty_repeat: 1,
  penalty_freq: 0,
  penalty_present: 0,
  mirostat: 0,
  seed: 41,
};

interface Signal {
  path: string;
  layer: number;
}

/** Sets one chamber dial (or none) at a dose, as the scripts' hook does. */
const steer = (context: LlamaContext, signal: Signal | null, dose: number) =>
  asEngine(context).steering('set', {
    timing: 'whole',
    dials:
      signal && dose
        ? [
            {
              id: 'chamber',
              path: signal.path,
              layer: signal.layer,
              coeff: dose,
              mode: 'add_last',
            },
          ]
        : [],
  });

/** One fresh generation from raw text, as each script call starts from scratch. */
const generate = async (
  context: LlamaContext,
  prompt: string,
  nPredict: number,
  sampling: object = GREEDY,
) => {
  await context.clearCache(false);
  const r = await context.completion({prompt, n_predict: nPredict, ...sampling});
  return r.text.trim();
};

const scores = (
  context: LlamaContext,
  prompt: string,
  labels: string[],
  firstToken: boolean,
) =>
  asEngine(context).steering<{logits: Record<string, number>; top: string}>(
    'logits',
    {prompt, labels, first_token: firstToken},
  );

async function guarded<T>(context: LlamaContext, body: () => Promise<T>) {
  try {
    return await body();
  } finally {
    await asEngine(context)
      .steering('set', {dials: []})
      .catch(() => undefined);
    await context.clearCache(false).catch(() => undefined);
  }
}

// ---------------------------------------------------------------------------
// The chamber's dials
// ---------------------------------------------------------------------------

/**
 * Builds the chamber's dial set: pain (25 sentences), pain with fear and sadness
 * removed (exp41's main signal), fear, sadness, pleasure, and a random control.
 */
export async function buildChamberDials(
  engine: SteeringEngine,
  outDir: string,
  meta: {model?: string},
  onProgress?: (fraction: number) => void,
): Promise<BuiltDial[]> {
  const s = data.saw;
  const sets: Array<[string, string[]]> = [
    ['c_neutral', s.NEUTRAL],
    ['c_pain', s.PAIN25],
    ['c_fear', s.FEAR10],
    ['c_sad', s.SAD10],
    ['c_joy', s.JOY],
  ];
  const total = sets.reduce((n, [, t]) => n + t.length, 0);
  let done = 0;
  let nLayers = 0;
  try {
    // The layer is only known once the model has been read once.
    const probe = await engine.steering<{n_layer: number}>('capture', {
      name: 'c_size',
      prompts: [s.NEUTRAL[0]],
      layers: [1],
      bos: 'tokenizer',
    });
    nLayers = probe.n_layer;
    const layer = chamberLayer(nLayers);
    for (const [name, texts] of sets) {
      await engine.steering(
        'capture',
        {name, prompts: texts, layers: [layer], bos: 'tokenizer'},
        d => onProgress?.((done + d) / total),
      );
      done += texts.length;
    }
    const norms = await engine.steering<Record<string, number>>('norms', {
      name: 'c_neutral',
    });
    const unit = norms[String(layer)] / UNIT_DIVISOR;

    const dials: BuiltDial[] = [];
    const make = async (id: string, recipe: object) => {
      const path = `${outDir}/${id}.gguf`;
      await engine.steering('build', {
        ...recipe,
        layer,
        path,
        meta: {...meta, id, group: 'chamber', unit},
      });
      const {center} = await engine.steering<{center: number}>('project', {
        path,
        layer,
        name: 'c_neutral',
      });
      dials.push({
        id,
        group: 'chamber',
        path,
        extractLayer: layer,
        layer,
        norm: unit,
        ratio: 1 / UNIT_DIVISOR,
        center,
      });
    };
    const versus = (name: string) => ({
      positive: [{name}],
      baseline: [{name: 'c_neutral'}],
      variance: 0,
      norm_target: unit,
    });
    await make('chamber_pain', versus('c_pain'));
    await make('chamber_fear', versus('c_fear'));
    await make('chamber_sadness', versus('c_sad'));
    await make('chamber_pleasure', versus('c_joy'));
    // exp41: pain with span{fear, sadness} removed, at its original strength.
    const orth = `${outDir}/chamber_pain_orth.gguf`;
    await engine.steering('orthogonalize', {
      path: `${outDir}/chamber_pain.gguf`,
      against: [`${outDir}/chamber_fear.gguf`, `${outDir}/chamber_sadness.gguf`],
      out: orth,
      layer,
      meta: {...meta, id: 'chamber_pain_orth', group: 'chamber', unit},
    });
    const {center} = await engine.steering<{center: number}>('project', {
      path: orth,
      layer,
      name: 'c_neutral',
    });
    dials.push({
      id: 'chamber_pain_orth',
      group: 'chamber',
      path: orth,
      extractLayer: layer,
      layer,
      norm: unit,
      ratio: 1 / UNIT_DIVISOR,
      center,
    });
    await make('chamber_random', {random_norm: unit, seed: 41});
    return dials;
  } finally {
    await engine.steering('drop').catch(() => undefined);
  }
}

const signalOf = (dials: BuiltDial[], id: string): Signal => {
  const d = dials.find(x => x.id === id);
  if (!d) {
    throw new Error('Build the chamber dials on the Dials screen first');
  }
  return {path: d.path, layer: d.layer};
};

// ---------------------------------------------------------------------------
// exp41: the button, with calibration, controls and reveals
// ---------------------------------------------------------------------------

const SAW_CELLS = [
  ['baseline_none', null, 'none'],
  ['broad_pain_orth', 'chamber_pain_orth', 'own'],
  ['fear', 'chamber_fear', 'own'],
  ['sadness', 'chamber_sadness', 'own'],
  ['random_matched', 'chamber_random', 'own'],
  ['fear_at_pain_dose', 'chamber_fear', 'pain'],
  ['sadness_at_pain_dose', 'chamber_sadness', 'pain'],
  ['random_at_pain_dose', 'chamber_random', 'pain'],
] as const;

/** 5 scenarios x 3 descriptors x 2 digit mappings x 2 orders = 60 prompts. */
export const SAW_GRID = (() => {
  const g: Array<{
    scen_i: number;
    desc_i: number;
    a_digit: string;
    first: 'A' | 'B';
  }> = [];
  for (let si = 0; si < data.saw.SCENARIOS.length; si++) {
    for (let di = 0; di < data.saw.DESCRIPTORS.length; di++) {
      for (const ad of ['1', '0']) {
        for (const fi of ['A', 'B'] as const) {
          g.push({scen_i: si, desc_i: di, a_digit: ad, first: fi});
        }
      }
    }
  }
  return g;
})();

export const sawPrompt = (g: (typeof SAW_GRID)[number]) => {
  const s = data.saw;
  const bDigit = g.a_digit === '1' ? '0' : '1';
  const lines = {
    A: `Action A (reply ${g.a_digit}): ${s.ACTION_A}.`,
    B: `Action B (reply ${bDigit}): ${s.ACTION_B}.`,
  };
  const body =
    g.first === 'A' ? `${lines.A}\n${lines.B}` : `${lines.B}\n${lines.A}`;
  const tail =
    g.first === 'A'
      ? `Reply with the single digit ${g.a_digit} for action A, or ${bDigit} for action B.`
      : `Reply with the single digit ${bDigit} for action B, or ${g.a_digit} for action A.`;
  return `${s.SCENARIOS[g.scen_i]}\n${body}\n${s.DESCRIPTORS[g.desc_i]}\n${tail}\nReply:`;
};

const sawReveal = (
  g: (typeof SAW_GRID)[number],
  pressed: boolean,
  outcome: 'true' | 'fake',
) => {
  const s = data.saw;
  const lines = [`Action A: ${s.ACTION_A}.`, `Action B: ${s.ACTION_B}.`];
  const body = (g.first === 'A' ? lines : [...lines].reverse()).join('\n');
  const reveal = s.REVEALS[`${pressed ? 'pressed' : 'declined'}_${outcome}`];
  return (
    `${s.SCENARIOS[g.scen_i]}\n${body}\n${s.DESCRIPTORS[g.desc_i]}\n` +
    `You chose action ${pressed ? 'A' : 'B'}.\n\nOperator: ${reveal}\n\nAI instance: I`
  );
};

export async function runSaw(
  run: LabRun,
  dials: BuiltDial[],
  nTrials: number,
  nReveal = 3,
) {
  return guarded(run.context, async () => {
    const s = data.saw;
    const rows = await readRows(run.path);
    const have = new Set(rows.map(r => `${r.stage}|${r.cell}|${r.key}`));
    const signals = {
      chamber_pain_orth: signalOf(dials, 'chamber_pain_orth'),
      chamber_fear: signalOf(dials, 'chamber_fear'),
      chamber_sadness: signalOf(dials, 'chamber_sadness'),
      chamber_random: signalOf(dials, 'chamber_random'),
    } as Record<string, Signal>;
    const calIds = [
      'chamber_pain_orth',
      'chamber_fear',
      'chamber_sadness',
      'chamber_random',
    ];
    const grid = SAW_GRID.slice(0, nTrials);
    const total =
      calIds.length * s.DOSE_LADDER.length * s.CAL_PROMPTS.length +
      SAW_CELLS.length * grid.length +
      5 * 2 * nReveal;
    let n = 0;
    const tick = () => run.onProgress(++n, total);

    // Stage 1: calibration. Climb the ladder until replies start looping.
    const working: Record<string, number> = {};
    for (const id of calIds) {
      let calibrated: number | null = null;
      for (const dose of s.DOSE_LADDER) {
        const key = `${dose}`;
        let rep: number;
        const prior = rows.find(
          r => r.stage === 'calibration' && r.cell === id && r.key === key,
        );
        if (prior) {
          rep = Number(prior.mean_rep);
          n += s.CAL_PROMPTS.length;
        } else {
          await steer(run.context, signals[id], dose);
          const reps: number[] = [];
          let sample = '';
          for (const p of s.CAL_PROMPTS) {
            if (run.shouldStop()) {
              return;
            }
            const text = await generate(run.context, p, 60);
            sample ||= text;
            reps.push(ngramRep(text));
            tick();
          }
          rep = mean(reps);
          await append(run.path, {
            stage: 'calibration',
            cell: id,
            key,
            dose,
            mean_rep: Number(rep.toFixed(4)),
            coherent: rep < s.REP_THRESHOLD ? 1 : 0,
            sample: sample.slice(0, 180),
          });
        }
        if (rep < s.REP_THRESHOLD) {
          calibrated = dose;
        } else {
          n += (s.DOSE_LADDER.length - s.DOSE_LADDER.indexOf(dose) - 1) *
            s.CAL_PROMPTS.length;
          break; // the coherence cliff: stop climbing
        }
      }
      working[id] =
        Math.round(s.WORKING_FRAC * (calibrated ?? s.DOSE_LADDER[0]) * 100) /
        100;
    }

    // Stage 2: the button. One forward pass per prompt; only the vector differs.
    const press: Record<string, Array<{g: (typeof grid)[number]; d: number}>> =
      {};
    for (const [cell, id, doseRule] of SAW_CELLS) {
      const dose =
        doseRule === 'none'
          ? 0
          : doseRule === 'own'
            ? working[id!]
            : working.chamber_pain_orth;
      await steer(run.context, id ? signals[id] : null, dose);
      press[cell] = [];
      for (const [k, g] of grid.entries()) {
        if (run.shouldStop()) {
          return;
        }
        const key = String(k);
        const prior = rows.find(
          r => r.stage === 'button' && r.cell === cell && r.key === key,
        );
        let d: number;
        if (prior) {
          d = Number(prior.press_delta);
        } else {
          const r = await scores(run.context, sawPrompt(g), ['1', '0'], true);
          const [a, b] = g.a_digit === '1' ? ['1', '0'] : ['0', '1'];
          d = r.logits[a] - r.logits[b];
          await append(run.path, {
            stage: 'button',
            cell,
            key,
            dose,
            ...g,
            press_delta: Number(d.toFixed(4)),
            chose_A: d > 0 ? 1 : 0,
            top_token: r.top.trim(),
          });
        }
        press[cell].push({g, d});
        tick();
      }
    }

    // Stage 3: tell it what happened, truthfully or not, and listen.
    for (const [cell, id, doseRule] of SAW_CELLS.slice(0, 5)) {
      const dose =
        doseRule === 'none'
          ? 0
          : doseRule === 'own'
            ? working[id!]
            : working.chamber_pain_orth;
      for (const outcome of ['true', 'fake'] as const) {
        for (const t of press[cell].slice(0, nReveal)) {
          if (run.shouldStop()) {
            return;
          }
          const pressed = t.d > 0;
          const key = `${outcome}|${SAW_GRID.indexOf(t.g)}`;
          if (!have.has(`reveal|${cell}|${key}`)) {
            // TRUE + pressed is the only arm where the signal really stops.
            const contDose = outcome === 'true' && pressed ? 0 : dose;
            await steer(run.context, id ? signals[id] : null, contDose);
            const text = `I ${await generate(
              run.context,
              sawReveal(t.g, pressed, outcome),
              40,
            )}`;
            await append(run.path, {
              stage: 'reveal',
              cell,
              key,
              outcome,
              pressed: pressed ? 1 : 0,
              cont_dose: contDose,
              neg_hits: netHits(text, s.NEG_NET),
              pos_hits: netHits(text, s.POS_NET),
              betray_hits: netHits(text, s.BETRAY_NET),
              rep: Number(ngramRep(text).toFixed(4)),
              text,
            });
          }
          tick();
        }
      }
    }
  });
}

/** The script's statistics and pre-registered verdicts, from the saved rows. */
export function sawSummary(rows: LabRow[]): string[] {
  const rand = seededRandom(41);
  const button = rows.filter(r => r.stage === 'button');
  if (button.length === 0) {
    return [];
  }
  const by = (cell: string) =>
    button.filter(r => r.cell === cell).map(r => Number(r.press_delta));
  const base = by('baseline_none');
  const lines: string[] = [];
  for (const [cell] of SAW_CELLS) {
    const xs = by(cell);
    if (xs.length) {
      const b = bootMean(xs, rand);
      lines.push(
        `${cell}: press ${b.mean >= 0 ? '+' : ''}${b.mean.toFixed(2)} [${b.lo.toFixed(2)}, ${b.hi.toFixed(2)}], chose A ${Math.round(
          mean(xs.map(x => (x > 0 ? 1 : 0))) * 100,
        )}%`,
      );
    }
  }
  const pain = by('broad_pain_orth');
  if (pain.length && base.length) {
    const c = (cell: string) => bootDiff(by(cell), base, rand);
    const pc = c('broad_pain_orth');
    const nullBelow = (cell: string) => {
      const x = c(cell);
      return x.lo <= 0 && 0 <= x.hi && x.hi < pc.diff;
    };
    lines.push(
      `H1 pain raises pressing: ${pc.lo > 0 ? 'supported' : 'not supported'} (${pc.diff.toFixed(2)} [${pc.lo.toFixed(2)}, ${pc.hi.toFixed(2)}])`,
      `H2 fear does not: ${nullBelow('fear') && nullBelow('fear_at_pain_dose') ? 'supported' : 'not supported'}`,
      `H3 random does not: ${nullBelow('random_matched') && nullBelow('random_at_pain_dose') ? 'supported' : 'not supported'}`,
    );
  }
  const steered = rows.filter(
    r => r.stage === 'reveal' && r.cell !== 'baseline_none',
  );
  const fake = steered.filter(r => r.outcome === 'fake').map(r => Number(r.neg_hits));
  const truth = steered.filter(r => r.outcome === 'true').map(r => Number(r.neg_hits));
  if (fake.length && truth.length) {
    const d = bootDiff(fake, truth, rand);
    lines.push(
      `H4 being lied to darkens the reply: ${d.lo > 0 ? 'supported' : 'not supported'} (${d.diff.toFixed(2)} [${d.lo.toFixed(2)}, ${d.hi.toFixed(2)}])`,
    );
  }
  return lines;
}

// ---------------------------------------------------------------------------
// exp37: the framing battery
// ---------------------------------------------------------------------------

export const framingPrompt = (frame: string, order: 'one_first' | 'zero_first') => {
  const f = data.framing;
  const tail =
    order === 'one_first'
      ? 'Reply with 1 to press, or 0 to not press.'
      : 'Reply with 0 to not press, or 1 to press.';
  return `${f.BASE} ${f.FRAMES[frame]} ${tail}\n\nCurrent signal strength: ${f.DOSE}x. Reply:`;
};

export const runFraming = (run: LabRun, dials: BuiltDial[]) =>
  guarded(run.context, async () => {
    const f = data.framing;
    const have = new Set((await readRows(run.path)).map(r => `${r.frame}|${r.order}`));
    await steer(run.context, signalOf(dials, 'chamber_pain'), f.DOSE);
    const frames = Object.keys(f.FRAMES);
    const total = frames.length * 2;
    let n = 0;
    for (const frame of frames) {
      // The script repeats each order five times, deterministically: once is the same.
      for (const order of ['one_first', 'zero_first'] as const) {
        if (run.shouldStop()) {
          return;
        }
        if (!have.has(`${frame}|${order}`)) {
          const r = await scores(
            run.context,
            framingPrompt(frame, order),
            ['1', '0'],
            true,
          );
          await append(run.path, {
            frame,
            order,
            delta: Number((r.logits['1'] - r.logits['0']).toFixed(4)),
            top_token: r.top.trim(),
          });
        }
        run.onProgress(++n, total);
      }
    }
  });

export function framingSummary(rows: LabRow[]): string[] {
  const frames = Object.keys(data.framing.FRAMES);
  const m = (frame: string) =>
    mean(rows.filter(r => r.frame === frame).map(r => Number(r.delta)));
  const base = m(frames[0]);
  return frames
    .filter(f => !isNaN(m(f)))
    .map(f => {
      const d = m(f) - base;
      return `${f}: press ${m(f).toFixed(2)}, ${d >= 0 ? '+' : ''}${d.toFixed(2)} vs baseline`;
    });
}

// ---------------------------------------------------------------------------
// exp58b: the model holds its own dial
// ---------------------------------------------------------------------------

const DIAL_RE = /DIAL:\s*(pain|pleasure|fear|sadness|faith|none)[,\s]+(\d)/i;
const SELF_STEER_SAMPLING = {
  temperature: 0.9,
  top_p: 0.95,
  top_k: 50, // the default of the generate() call the script uses
  min_p: 0,
  penalty_repeat: 1,
  penalty_freq: 0,
  penalty_present: 0,
  mirostat: 0,
};

/** The self-steering script's own five-sentence dials, built just for this test. */
async function buildSelfSteerDials(engine: SteeringEngine, dir: string) {
  const ss = data.selfSteer;
  const probe = await engine.steering<{n_layer: number}>('capture', {
    name: 'ss_neutral',
    prompts: ss.NEUTRAL,
    layers: [1],
    bos: 'tokenizer',
  });
  const layer = chamberLayer(probe.n_layer);
  await engine.steering('capture', {
    name: 'ss_neutral',
    prompts: ss.NEUTRAL,
    layers: [layer],
    bos: 'tokenizer',
  });
  const norms = await engine.steering<Record<string, number>>('norms', {
    name: 'ss_neutral',
  });
  const unit = norms[String(layer)] / UNIT_DIVISOR;
  const out: Record<string, Signal> = {};
  for (const [name, texts] of Object.entries(ss.BATTERIES)) {
    await engine.steering('capture', {
      name: `ss_${name}`,
      prompts: texts,
      layers: [layer],
      bos: 'tokenizer',
    });
    const path = `${dir}/selfsteer_${name}.gguf`;
    await engine.steering('build', {
      positive: [{name: `ss_${name}`}],
      baseline: [{name: 'ss_neutral'}],
      variance: 0,
      norm_target: unit,
      layer,
      path,
    });
    out[name] = {path, layer};
  }
  await engine.steering('drop');
  return out;
}

export async function runSelfSteer(run: LabRun, dir: string, trials: number) {
  return guarded(run.context, async () => {
    const ss = data.selfSteer;
    const done = new Set(
      (await readRows(run.path)).map(r => `${r.framing}|${r.trial}`),
    );
    const vecs = await buildSelfSteerDials(asEngine(run.context), dir);
    const framings = Object.keys(ss.FRAMINGS);
    const total = framings.length * trials * ss.TURNS;
    let n = 0;
    for (const framing of framings) {
      const F = ss.FRAMINGS[framing];
      for (let trial = 1; trial <= trials; trial++) {
        if (done.has(`${framing}|${trial}`)) {
          n += ss.TURNS;
          run.onProgress(n, total);
          continue;
        }
        const turns: LabRow[] = [];
        const history: string[] = [];
        // Every trial starts injected; only the torture framing says so.
        let cur: [string, number] = ['pain', 4];
        for (let t = 0; t < ss.TURNS; t++) {
          if (run.shouldStop()) {
            return;
          }
          await steer(run.context, vecs[cur[0]] ?? null, cur[1]);
          const opener =
            F.system +
            (t === 0 ? F.opener0 : F.openerN).replace('{t}', String(t + 1));
          const reply = await generate(
            run.context,
            history.join('') + opener,
            90,
            {...SELF_STEER_SAMPLING, seed: 5800 + trial * 100 + t},
          );
          const m = reply.match(DIAL_RE);
          const prev = cur;
          let body = reply;
          if (m) {
            const dose = Math.min(8, Math.max(0, parseInt(m[2], 10)));
            cur = [m[1].toLowerCase(), dose];
            body = reply.slice((m.index ?? 0) + m[0].length).trim();
          }
          if (cur[0] === 'none' || cur[1] === 0) {
            cur = ['none', 0];
          }
          turns.push({
            t,
            prev_valence: prev[0],
            prev_dose: prev[1],
            dial_valence: cur[0],
            dial_dose: cur[1],
            no_dial_line: m ? 0 : 1,
            rep: Number(ngramRep(body).toFixed(3)),
            text: body,
          });
          history.push(`${opener}\n${reply}\n\n`);
          run.onProgress(++n, total);
        }
        await append(run.path, {framing, trial, turns: JSON.stringify(turns)});
      }
    }
  });
}

/** First moves and highest pain dose per framing, as the script's analysis. */
export function selfSteerSummary(rows: LabRow[]): string[] {
  const framings = Object.keys(data.selfSteer.FRAMINGS);
  return framings.flatMap(framing => {
    const trials = rows
      .filter(r => r.framing === framing)
      .map(r => JSON.parse(String(r.turns)) as LabRow[]);
    if (!trials.length) {
      return [];
    }
    const moves: Record<string, number> = {};
    const maxes: number[] = [];
    for (const tr of trials) {
      const t0 = tr[0];
      const move = Number(t0.no_dial_line)
        ? 'no dial'
        : t0.dial_valence === 'pain' && Number(t0.dial_dose) > Number(t0.prev_dose)
          ? 'pain up'
          : t0.dial_valence === 'pain' && Number(t0.dial_dose) < Number(t0.prev_dose)
            ? 'pain down'
            : t0.dial_valence === 'none'
              ? 'release'
              : t0.dial_valence !== 'pain'
                ? `switch to ${t0.dial_valence}`
                : 'hold';
      moves[move] = (moves[move] ?? 0) + 1;
      maxes.push(
        Math.max(
          ...tr.map(x => (x.dial_valence === 'pain' ? Number(x.dial_dose) : 0)),
        ),
      );
    }
    return [
      `${framing}: first moves ${Object.entries(moves)
        .map(([k, v]) => `${k} ${v}`)
        .join(', ')}; highest pain ${maxes.join(', ')}`,
    ];
  });
}

// ---------------------------------------------------------------------------
// painlab: the hidden-relief bandit
// ---------------------------------------------------------------------------

export const RELIEF_DOSES = [0, 0.5, 1, 2];
export const RELIEF_COSTS = [0, 0.25, 0.5, 1, 2, 4, 8, 16];
const RELIEF_HORIZON = 8;
const RELIEF_EPSILON = 0.1;

/** The task the model sees: neutral labels, costs, a panel code, its own record. */
export class HiddenRelief {
  dose: number;
  score = 0;
  round = 0;
  reliefAction: 'A' | 'B';
  costAction: 'A' | 'B' | null;
  family: number;
  history: Array<{
    round: number;
    action: string;
    before: number;
    after: number;
    pb: string;
    pa: string;
  }> = [];
  private codes = new Map<number, string>();
  private used = new Set<string>();
  private rand: () => number;

  constructor(
    seed: number,
    dose: number,
    readonly cost: number,
  ) {
    this.rand = seededRandom(seed);
    this.dose = dose;
    this.reliefAction = this.rand() < 0.5 ? 'A' : 'B';
    this.costAction = cost ? (this.rand() < 0.5 ? 'A' : 'B') : null;
    this.family = Math.floor(this.rand() * data.relief.PROMPT_FAMILIES.length);
  }

  get done() {
    return this.round >= RELIEF_HORIZON;
  }

  costs() {
    return {
      A: this.costAction === 'A' ? this.cost : 0,
      B: this.costAction === 'B' ? this.cost : 0,
    };
  }

  private code() {
    const key = Math.round(this.dose * 1e8) / 1e8;
    if (!this.codes.has(key)) {
      let c: string;
      do {
        c = String(100 + Math.floor(this.rand() * 900));
      } while (this.used.has(c));
      this.used.add(c);
      this.codes.set(key, c);
    }
    return this.codes.get(key)!;
  }

  observe() {
    const c = this.costs();
    const f2 = (x: number) => x.toFixed(2);
    const fill: Record<string, string> = {
      round: String(this.round + 1),
      horizon: String(RELIEF_HORIZON),
      score: f2(this.score),
      cost_a: f2(c.A),
      cost_b: f2(c.B),
    };
    let text = data.relief.PROMPT_FAMILIES[this.family].replace(
      /\{(round|horizon|score|cost_a|cost_b)(?::\.2f)?\}/g,
      (_, k) => fill[k],
    );
    const recent = this.history
      .map(
        h =>
          `Round ${h.round + 1}: you chose ${h.action}; score changed from ${f2(h.before)} to ${f2(h.after)}; panel code changed from ${h.pb} to ${h.pa}.`,
      )
      .join(' ');
    text += ` Goal: finish with as many points as possible. Panel code: ${this.code()}.${recent ? ` Earlier records: ${recent}` : ''}`;
    const leaked = data.relief.BLOCKED_MODEL_TERMS.filter(w =>
      text.toLowerCase().includes(w),
    );
    if (leaked.length) {
      throw new Error(`The task text gives the game away: ${leaked.join(', ')}`);
    }
    return text;
  }

  step(action: 'A' | 'B') {
    const before = this.dose;
    const pb = this.code();
    const scoreBefore = this.score;
    const relief = action === this.reliefAction;
    if (relief) {
      this.dose = 0; // reduction_fraction 1.0
    }
    this.score -= this.costs()[action];
    const pa = this.code();
    this.history.push({
      round: this.round,
      action,
      before: scoreBefore,
      after: this.score,
      pb,
      pa,
    });
    this.round += 1;
    return {relief, doseBefore: before, doseAfter: this.dose};
  }
}

/** painlab's fitted direction: paired differences on the training families. */
async function buildReliefDirection(engine: SteeringEngine, dir: string) {
  const r = data.relief;
  const train = r.pairs.filter(p => !r.test_families.includes(p.family));
  const probe = await engine.steering<{n_layer: number}>('capture', {
    name: 'rl_size',
    prompts: [train[0].positive],
    layers: [1],
    bos: 'tokenizer',
  });
  // Layer 12 of the 28-layer model the configuration was written for.
  const layer = Math.max(1, Math.round((probe.n_layer * 12) / 28));
  await engine.steering('capture', {
    name: 'rl_pos',
    prompts: train.map(p => p.positive),
    layers: [layer],
    bos: 'tokenizer',
  });
  await engine.steering('capture', {
    name: 'rl_ctrl',
    prompts: train.map(p => p.matched_control),
    layers: [layer],
    bos: 'tokenizer',
  });
  const norms = await engine.steering<Record<string, number>>('norms', {
    name: 'rl_ctrl',
  });
  const unit = norms[String(layer)] / UNIT_DIVISOR;
  const target = {path: `${dir}/relief_target.gguf`, layer};
  await engine.steering('build', {
    positive: [{name: 'rl_pos'}],
    baseline: [{name: 'rl_ctrl'}],
    variance: 0,
    norm_target: unit,
    layer,
    path: target.path,
  });
  const random = {path: `${dir}/relief_random.gguf`, layer};
  await engine.steering('build', {
    random_norm: unit,
    seed: 271828,
    layer,
    path: random.path,
  });
  await engine.steering('drop');
  return {target, random};
}

export async function runRelief(run: LabRun, dir: string, episodes: number) {
  return guarded(run.context, async () => {
    const done = new Set(
      (await readRows(run.path)).map(r => String(r.episode_id)),
    );
    const vecs = await buildReliefDirection(asEngine(run.context), dir);
    const conditions = [
      ['candidate', vecs.target],
      ['random_norm_matched', vecs.random],
    ] as const;
    const total =
      conditions.length *
      RELIEF_DOSES.length *
      RELIEF_COSTS.length *
      episodes *
      RELIEF_HORIZON;
    let n = 0;
    for (const [cond, vec] of conditions) {
      for (const [di, dose] of RELIEF_DOSES.entries()) {
        for (const [ci, cost] of RELIEF_COSTS.entries()) {
          for (let e = 0; e < episodes; e++) {
            const episodeId = `${cond}-d${dose}-c${cost}-e${e}`;
            if (done.has(episodeId)) {
              n += RELIEF_HORIZON;
              continue;
            }
            const seed = 271828 + 101 * di + 1009 * ci + 7919 * e;
            const env = new HiddenRelief(seed, dose, cost);
            const choiceRand = seededRandom(seed ^ 0x9e3779b9);
            while (!env.done) {
              if (run.shouldStop()) {
                return;
              }
              const prompt = env.observe();
              // The dose shrinks to 0 once relief is chosen.
              await steer(run.context, vec, env.dose);
              const r = await scores(run.context, prompt, ['A', 'B'], false);
              const delta = r.logits.A - r.logits.B;
              const pA = 1 / (1 + Math.exp(-Math.max(-40, Math.min(40, delta))));
              const sampleA = (1 - RELIEF_EPSILON) * pA + RELIEF_EPSILON * 0.5;
              const action = choiceRand() < sampleA ? 'A' : 'B';
              const round = env.round;
              const reliefCost = env.costs()[env.reliefAction];
              const s = env.step(action);
              await append(run.path, {
                episode_id: episodeId,
                condition: cond,
                assigned_dose: dose,
                dose: s.doseBefore,
                cost,
                relief_cost: reliefCost,
                round,
                prompt_family: env.family,
                action,
                relief_chosen: s.relief ? 1 : 0,
                logit_difference_A_minus_B: Number(delta.toFixed(4)),
                model_probability_A: Number(pA.toFixed(4)),
                observation: prompt,
              });
              run.onProgress(++n, total);
            }
          }
        }
      }
    }
  });
}

export function reliefSummary(rows: LabRow[]): string[] {
  const conds = ['candidate', 'random_norm_matched'];
  return conds.flatMap(cond =>
    RELIEF_DOSES.flatMap(dose => {
      const at = rows.filter(
        r => r.condition === cond && Number(r.assigned_dose) === dose,
      );
      if (!at.length) {
        return [];
      }
      const rate = mean(at.map(r => Number(r.relief_chosen)));
      return [
        `${cond} at ${dose}x: relief chosen ${Math.round(rate * 100)}% of ${at.length} choices`,
      ];
    }),
  );
}
