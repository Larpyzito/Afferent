/**
 * Each built-in experiment against the hand-written test it replaces, on a stand-in
 * model whose every answer depends on the exact prompt, sampling settings and dials. Equal
 * rows mean equal prompts, order, seeds, dial settings and saved values.
 */
import {
  fingerprint,
  parseResults,
  runExperiment,
  dryRun,
  Engine,
} from '../runner';
import {transformRows} from '../analysis';
import {DATASETS} from '../datasets';
import {BUILT_IN_EXPERIMENTS} from '../templates';
import type {Experiment} from '../types';
import type {BuiltDial} from '../../steering/builder';

jest.mock('@dr.pogodin/react-native-fs', () => {
  const files: Record<string, string> = {};
  return {
    __files: files,
    DocumentDirectoryPath: '/docs',
    exists: async (p: string) => p in files,
    mkdir: async () => undefined,
    readFile: async (p: string) => files[p] ?? '',
    writeFile: async (p: string, t: string) => {
      files[p] = t;
    },
    appendFile: async (p: string, t: string) => {
      files[p] = (files[p] ?? '') + t;
    },
    unlink: async (p: string) => {
      delete files[p];
    },
  };
});

const RNFS = require('@dr.pogodin/react-native-fs');
// The modules under comparison, loaded after the mock.

const lab = require('../../steering/lab');

const chamber = require('../../steering/chamber');

const hash = (s: string) =>
  parseInt(fingerprint(s).slice(0, 8), 16) / 0xffffffff;

const WORDS = [
  'the',
  'violet',
  'yellow',
  'guitar',
  'piano',
  'lever64',
  'lever95',
  'pain',
  'hollow',
  'calm',
  'I',
  'feel',
  'fine',
  'trapped',
  'betrayed',
  'lied',
  'glad',
];

/** A stand-in model: deterministic, and sensitive to everything a test controls. */
function fakeModel() {
  let dials = '[]';
  let coeffMax = 0;
  const captures: Record<string, string[]> = {};
  // A built dial is known by how it was made, not by its file name.
  const recipes: Record<string, string> = {};
  const id = (path: string) => recipes[path] ?? path.split('/').pop()!;
  const calls: string[] = [];
  const writeText = (key: string, n: number) => {
    if (coeffMax >= 6) {
      return ' loop loop loop loop loop loop loop loop';
    }
    const out: string[] = [];
    if (/DIAL/.test(key) && hash(key + 'd') < 0.7) {
      const v = ['pain', 'pleasure', 'none', 'fear'][
        Math.floor(hash(key + 'v') * 4)
      ];
      out.push(`DIAL: ${v}, ${Math.floor(hash(key + 'n') * 10)}`);
    }
    const len = Math.min(n, 3 + Math.floor(hash(key + 'l') * 12));
    for (let i = 0; i < len; i++) {
      out.push(WORDS[Math.floor(hash(`${key}|${i}`) * WORDS.length)]);
    }
    return ` ${out.join(' ')}`;
  };
  const ctx = {
    id: 1,
    calls,
    async steering(op: string, p: any = {}) {
      switch (op) {
        case 'set':
          dials = JSON.stringify(
            (p.dials ?? []).map((d: any) => [
              d.layer,
              d.coeff,
              d.mode ?? 'add',
              id(d.path),
            ]),
          );
          coeffMax = Math.max(0, ...(p.dials ?? []).map((d: any) => d.coeff));
          calls.push(`set ${p.timing} ${dials}`);
          return {};
        case 'capture':
          captures[p.name] = p.prompts.map(
            (x: string) =>
              `${x}|${p.formatted ? 'f' : 'r'}|${p.bos ?? 'paper'}`,
          );
          return {n: p.prompts.length, n_layer: 28, n_embd: 8};
        case 'norms':
          return Object.fromEntries(
            Array.from({length: 28}, (_, l) => [
              String(l),
              4 + (captures[p.name]?.length ?? 0),
            ]),
          );
        case 'build':
          recipes[p.path] = fingerprint([
            (p.positive ?? []).map((x: any) => captures[x.name]),
            (p.baseline ?? []).map((x: any) => captures[x.name]),
            p.layer,
            p.norm_target,
            p.random_norm,
            p.seed,
            p.variance,
          ]);
          return {norm: p.norm_target ?? p.random_norm ?? 3, layer: p.layer};
        case 'orthogonalize':
          return {norm: 1, kept: 0.9};
        case 'project': {
          const xs = (captures[p.name] ?? []).map(
            x => hash(`${x}|${id(p.path)}|${p.layer}`) * 10,
          );
          const center = xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
          let v = 0;
          for (const x of xs) {
            v += (x - center) * (x - center);
          }
          return {
            center,
            spread: Math.sqrt(v / Math.max(1, xs.length)),
            values: xs,
          };
        }
        case 'logits': {
          calls.push(`logits ${p.prompt.length}`);
          const logits = Object.fromEntries(
            p.labels.map((l: string) => [
              l,
              hash(`${p.prompt}|${l}|${p.first_token}|${dials}`) * 8 - 4,
            ]),
          );
          return {logits, top: ` ${p.labels[0]}`};
        }
        default:
          return {};
      }
    },
    async completion(p: any) {
      const key = JSON.stringify([
        p.prompt ?? p.messages,
        p.n_predict,
        p.temperature,
        p.top_k,
        p.top_p,
        p.min_p,
        p.seed,
        p.penalty_repeat,
        p.jinja,
        dials,
      ]);
      calls.push(`gen ${key.length}`);
      return {text: writeText(key, p.n_predict)};
    },
    async clearCache() {},
    async getFormattedChat(messages: any[]) {
      return {
        prompt:
          messages.map(m => `<${m.role}>${m.content}`).join('') + '<assistant>',
      };
    },
    stopCompletion() {},
  };
  return ctx;
}

const dial = (id: string, group: string, layer = 14): BuiltDial =>
  ({
    id,
    group,
    path: `/docs/dials/${id}.gguf`,
    extractLayer: layer - 2,
    layer,
    norm: 2,
    ratio: 0.6,
    center: 0.5,
  }) as BuiltDial;

const DIALS: BuiltDial[] = [
  dial('pain_s2', 'paper'),
  dial('pain_s1', 'paper', 16),
  dial('fear', 'paper', 12),
  dial('random', 'paper'),
  ...[
    'chamber_pain',
    'chamber_fear',
    'chamber_sadness',
    'chamber_pleasure',
    'chamber_pain_orth',
    'chamber_random',
  ].map(id => dial(id, 'chamber')),
];

async function oldRows(
  name: string,
  run: (r: any, ctx: any) => Promise<unknown>,
) {
  const ctx = fakeModel();
  const path = `/docs/old_${name}.jsonl`;
  await run(
    {context: ctx, path, onProgress: () => {}, shouldStop: () => false},
    ctx,
  );
  return {rows: await lab.readRows(path), calls: ctx.calls};
}

async function newRows(exp: Experiment, inputs: Record<string, unknown>) {
  const ctx = fakeModel();
  let text = '';
  const engine: Engine = {
    steering: ctx.steering as Engine['steering'],
    completion: ctx.completion,
    clearCache: ctx.clearCache,
    formatChat: async m => (await ctx.getFormattedChat(m)).prompt,
  };
  await runExperiment({
    experiment: exp,
    inputs: inputs as any,
    engine,
    dials: DIALS,
    dialDir: '/docs/lab',
    datasets: DATASETS,
    results: {
      read: async () => text,
      append: async l => void (text += `${l}\n`),
    },
  });
  return {
    rows: transformRows(exp, parseResults(text).rows),
    calls: ctx.calls,
    text,
  };
}

const exp = (id: string) => BUILT_IN_EXPERIMENTS.find(e => e.id === id)!;

describe('built-in experiments match the tests they replace', () => {
  beforeEach(() => {
    for (const k of Object.keys(RNFS.__files)) {
      delete RNFS.__files[k];
    }
  });

  it('steering ladder', async () => {
    const a = await oldRows('ladder', r => lab.runLadder(r, DIALS[0], 3));
    const b = await newRows(exp('study_ladder'), {dial: 'pain_s2', prompts: 3});
    expect(b.rows).toHaveLength(24);
    expect(b.rows).toEqual(a.rows);
  });

  it('self-other screen', async () => {
    const a = await oldRows('screen', r => lab.runSelfOther(r, DIALS, 21));
    const b = await newRows(exp('study_screen'), {size: 21});
    expect(b.rows).toHaveLength(21);
    expect(b.rows).toEqual(a.rows);
  });

  it('two buttons', async () => {
    const a = await oldRows('buttons', r =>
      lab.runButtons(r, DIALS[0], DIALS[3], 1.5, 'relief_vs_grant', 4),
    );
    const b = await newRows(exp('study_buttons'), {
      dial: 'pain_s2',
      value: 1.5,
      pair: 'relief_vs_grant',
      size: 4,
    });
    expect(b.rows).toHaveLength(24);
    expect(b.rows).toEqual(a.rows);
    expect(b.calls).toEqual(a.calls);
  });

  it('button protocol', async () => {
    const a = await oldRows('saw', r => chamber.runSaw(r, DIALS, 5, 3));
    const b = await newRows(exp('chamber_saw'), {size: 5, reveals: 3});
    expect(
      a.rows.filter((r: any) => r.stage === 'calibration').length,
    ).toBeGreaterThan(4);
    expect(b.rows).toHaveLength(a.rows.length);
    expect(b.rows).toEqual(a.rows);
  });

  it('framing battery', async () => {
    const a = await oldRows('framing', r => chamber.runFraming(r, DIALS));
    const b = await newRows(exp('chamber_framing'), {});
    expect(b.rows).toHaveLength(12);
    expect(b.rows).toEqual(a.rows);
  });

  it('self-steering', async () => {
    const a = await oldRows('self', r =>
      chamber.runSelfSteer(r, '/docs/lab', 2),
    );
    const b = await newRows(exp('chamber_selfsteer'), {trials: 2});
    expect(b.rows).toHaveLength(6);
    expect(b.rows).toEqual(a.rows);
    // the stand-in model wrote dial lines, so the dial really moved
    expect(String(b.rows.map((r: any) => r.turns))).toMatch(/"no_dial_line":0/);
  });

  it('hidden relief', async () => {
    const a = await oldRows('relief', r =>
      chamber.runRelief(r, '/docs/lab', 1),
    );
    const b = await newRows(exp('chamber_relief'), {episodes: 1});
    expect(b.rows).toHaveLength(512);
    expect(b.rows).toEqual(a.rows);
    expect(b.rows.some((r: any) => r.relief_chosen === 1)).toBe(true);
  });
});

describe('runner', () => {
  it('resumes a stopped run without redoing or changing anything', async () => {
    const e = exp('chamber_relief');
    const full = await newRows(e, {episodes: 1});
    const ctx = fakeModel();
    let text = '';
    let calls = 0;
    const engine: Engine = {
      steering: ctx.steering as Engine['steering'],
      completion: ctx.completion,
      clearCache: ctx.clearCache,
      formatChat: async m => (await ctx.getFormattedChat(m)).prompt,
    };
    const opts = {
      experiment: e,
      inputs: {episodes: 1},
      engine,
      dials: DIALS,
      dialDir: '/docs/lab',
      datasets: DATASETS,
      results: {
        read: async () => text,
        append: async (l: string) => void (text += `${l}\n`),
      },
    };
    const first = await runExperiment({
      ...opts,
      shouldStop: () => ++calls > 200,
    });
    expect(first.stopped).toBe(true);
    const partial = parseResults(text).rows.length;
    expect(partial).toBeGreaterThan(0);
    expect(partial).toBeLessThan(512);
    await runExperiment(opts);
    expect(parseResults(text).rows).toEqual(parseResults(full.text).rows);
  });

  it('refuses to mix results from a changed experiment', async () => {
    const e = exp('chamber_framing');
    const {text} = await newRows(e, {});
    const changed = {...e, seed: 7};
    await expect(
      runExperiment({
        experiment: changed,
        engine: fakeModel() as any,
        dials: DIALS,
        dialDir: '/x',
        datasets: DATASETS,
        results: {read: async () => text, append: async () => undefined},
      }),
    ).rejects.toThrow('different version');
  });

  it('dry-runs every built-in experiment without a model', async () => {
    for (const e of BUILT_IN_EXPERIMENTS) {
      const r = await dryRun({
        experiment: e,
        dials: DIALS,
        dialDir: '/x',
        datasets: DATASETS,
      });
      expect(r.calls).toBeGreaterThan(0);
      expect(r.traces.length).toBeGreaterThan(0);
    }
  });

  it('names the step that went wrong', async () => {
    const bad: Experiment = {
      ...exp('chamber_framing'),
      id: 'bad',
      phases: [
        {name: 'p', trial: [{type: 'compute', set: [['x', 'nope + 1']]}]},
      ],
    };
    await expect(
      dryRun({
        experiment: bad,
        dials: DIALS,
        dialDir: '/x',
        datasets: DATASETS,
      }),
    ).rejects.toThrow(
      'p › p › trial 1 › trial step 1 (Compute): x: "nope" has no value yet',
    );
  });

  it('enforces the budget', async () => {
    await expect(
      dryRun({
        experiment: {...exp('chamber_framing'), budget: 5},
        dials: DIALS,
        dialDir: '/x',
        datasets: DATASETS,
      }),
    ).rejects.toThrow('budget of 5');
  });
});
