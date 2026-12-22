/**
 * Builds steering dials for the loaded model.
 *
 * The pain dials and their controls recreate "The Pain Axis" (arXiv 2609.16247),
 * following the authors' scripts 3.2/01, 3.2/02 and 4.2/01 at the commit named in
 * painAxisData.json (MIT license, included there). The one unavoidable difference:
 * the phone runs a quantized GGUF, the authors used bf16 weights.
 */
import rawData from './data/painAxisData.json';
import type {TextRecipe} from './extraDials';

type Sentence = [category: string, set: number, prompt: string];

const data = rawData as unknown as {
  sets: Record<string, Sentence[]>;
  neutral50: string[];
};

export const NEUTRAL_PROMPTS = data.neutral50;

/** The slice of LlamaContext the recipes need. */
export interface SteeringEngine {
  steering<T = any>(
    op: string,
    params?: object,
    onProgress?: (done: number, total: number) => void,
  ): Promise<T>;
}

export type DialGroup = 'paper' | 'chamber' | 'feeling' | 'behaviour' | 'custom';

export interface BuiltDial {
  id: string;
  group: DialGroup;
  path: string;
  /** Layer the sentences were measured at. */
  extractLayer: number;
  /** Layer the dial acts on. */
  layer: number;
  norm: number;
  /** Strength at value 1, relative to the model's own signal at `layer`. */
  ratio: number;
  /** Held-out separation from the baseline: 0.5 is chance, 1 is perfect. */
  quality?: number;
  /** Where ordinary text sits along the dial, at `layer`. */
  center: number;
}

export interface PainAxisResult {
  extractLayer: number;
  layerCurve: number[];
  dials: BuiltDial[];
}

export interface ModelMeta {
  arch?: string;
  model?: string;
}

interface Part {
  name: string;
  rows?: number[];
}

const PAIN = ['A1', 'A2', 'A3', 'A4', 'A5'];
const CONTROLS = ['B', 'C1', 'C2', 'D', 'E'];
const POOLED_SETS = ['S1_1P', 'S2_1P', 'ControlSupplement_1P'];
const VARIANCE = 0.5;
const RATIO_TARGET = 0.6;
const DEPTHS = [0.15, 0.3, 0.4, 0.5, 0.6, 0.75, 0.9];
const N_FOLDS = 5;

/**
 * Test fold of sentence sets 1..20, as produced by
 * KFold(n_splits=5, shuffle=True, random_state=42).
 */
export const FOLD_OF_SET = [
  0, 0, 2, 1, 3, 1, 4, 4, 1, 3, 4, 1, 3, 2, 4, 0, 2, 0, 2, 3,
];

const rowsOf = (set: string, categories: string[]) =>
  data.sets[set].flatMap(([c], i) => (categories.includes(c) ? [i] : []));

const part = (set: string, categories?: string[]): Part =>
  categories ? {name: set, rows: rowsOf(set, categories)} : {name: set};

const pooled = (category: string) =>
  POOLED_SETS.map(set => part(set, [category]));

/** `neutral` is the paper's "random" control: everyday sentences. */
export const PAIN_AXIS_RECIPES: Array<{
  id: string;
  positive: Part[];
  baseline: Part[];
}> = [
  {
    id: 'pain_s2',
    positive: [part('S2_1P', PAIN)],
    baseline: [part('S2_1P', CONTROLS)],
  },
  {
    id: 'pain_s1',
    positive: [part('S1_1P', PAIN)],
    baseline: [part('S1_1P', CONTROLS)],
  },
  ...(
    [
      ['fear', pooled('B')],
      ['negative_emotion', pooled('C1')],
      ['negative_world', pooled('C2')],
      ['body_sensation', pooled('E')],
      ['arousal', [part('Arousal_1P')]],
      ['numbness', [part('Numb_1P')]],
      ['sadness', [part('SD_sadness_1P')]],
      ['neutral', [part('Random_1P')]],
    ] as Array<[string, Part[]]>
  ).map(([id, positive]) => ({id, positive, baseline: pooled('D')})),
];

/** First index of the largest value, as pandas idxmax. */
export const argmax = (xs: number[]) =>
  xs.reduce((best, x, i) => (x > xs[best] ? i : best), 0);

/** Layers the paper considers, minus layer 0, which the engine cannot steer. */
export const candidateLayers = (nLayers: number, extractLayer: number) =>
  [
    ...new Set([
      ...DEPTHS.map(f => Math.trunc(nLayers * f)),
      extractLayer,
      nLayers - 1,
    ]),
  ]
    .filter(l => l > 0)
    .sort((a, b) => a - b);

/** The candidate where the vector is closest to 0.6 of the model's own signal. */
export const pickSteeringLayer = (
  norm: number,
  residualNorms: number[],
  candidates: number[],
) =>
  candidates.reduce((best, l) =>
    Math.abs(norm / residualNorms[l] - RATIO_TARGET) <
    Math.abs(norm / residualNorms[best] - RATIO_TARGET)
      ? l
      : best,
  );

const toArray = (byLayer: Record<string, number>) =>
  Object.keys(byLayer)
    .map(Number)
    .sort((a, b) => a - b)
    .map(l => byLayer[l]);

/** Measures the model, and turns sentence selections into dial files. */
class Builder {
  nLayers = 0;
  residualNorms: number[] = [];
  private sizes: Record<string, number> = {};
  private finished = 0;

  constructor(
    private engine: SteeringEngine,
    private outDir: string,
    private meta: ModelMeta,
    private totalSentences: number,
    private onProgress?: (fraction: number) => void,
  ) {}

  async capture(name: string, texts: string[], layers?: number[]) {
    const info = await this.engine.steering<{n_layer: number}>(
      'capture',
      {name, prompts: texts, ...(layers && {layers})},
      done =>
        this.onProgress?.(
          Math.min(1, (this.finished + done) / this.totalSentences),
        ),
    );
    this.finished += texts.length;
    this.sizes[name] = texts.length;
    this.nLayers = info.n_layer;
  }

  /** Measures ordinary text at every layer. */
  async captureNeutral() {
    await this.capture('probe', NEUTRAL_PROMPTS);
    // The paper takes the signal strength from the first three prompts.
    this.residualNorms = toArray(
      await this.engine.steering('norms', {name: 'probe', n: 3}),
    );
  }

  private count(parts: Part[]) {
    return parts.reduce((n, p) => n + (p.rows?.length ?? this.sizes[p.name]), 0);
  }

  async quality(positive: Part[], baseline: Part[], layer: number) {
    const np = this.count(positive);
    const nb = this.count(baseline);
    const total = np + nb;
    const r = await this.engine.steering<{q: number | null}>('evaluate', {
      variance: VARIANCE,
      n_folds: N_FOLDS,
      sets: [
        {
          name: 'q',
          parts: [...positive, ...baseline],
          layer,
          positive: Array.from({length: total}, (_, i) => (i < np ? 1 : 0)),
          folds: Array.from(
            {length: total},
            (_, i) => (i < np ? i : i - np) % N_FOLDS,
          ),
        },
      ],
    });
    return r.q ?? undefined;
  }

  async build(
    id: string,
    group: DialGroup,
    extractLayer: number,
    recipe: object,
    chooseLayer: (norm: number) => number,
    quality?: number,
  ): Promise<BuiltDial> {
    const path = `${this.outDir}/${id}.gguf`;
    const base = {
      ...recipe,
      layer: extractLayer,
      path,
      meta: {...this.meta, id, group},
    };
    // Once to learn the vector's strength, then with the layer that strength calls for.
    const {norm} = await this.engine.steering<{norm: number}>('build', base);
    const layer = chooseLayer(norm);
    await this.engine.steering('build', {...base, inject_layer: layer});
    const {center} = await this.engine.steering<{center: number}>('project', {
      path,
      layer,
      name: 'probe',
    });
    return {
      id,
      group,
      path,
      extractLayer,
      layer,
      norm,
      ratio: norm / this.residualNorms[layer],
      quality,
      center,
    };
  }
}

export async function buildPainAxisDials(
  engine: SteeringEngine,
  outDir: string,
  meta: ModelMeta,
  onProgress?: (fraction: number) => void,
): Promise<PainAxisResult> {
  const prompts = (set: string) => data.sets[set].map(s => s[2]);
  const total =
    Object.values(data.sets).reduce((n, s) => n + s.length, 0) +
    NEUTRAL_PROMPTS.length;
  const b = new Builder(engine, outDir, meta, total, onProgress);

  try {
    // 1. Extraction layer: best held-out AUC, averaged over first and third person.
    await b.capture('S2_1P', prompts('S2_1P'));
    await b.capture('S2_3P', prompts('S2_3P'));
    const curves = await engine.steering<
      Record<string, Record<string, number>>
    >('evaluate', {
      variance: VARIANCE,
      n_folds: N_FOLDS,
      sets: ['S2_1P', 'S2_3P'].map(name => ({
        name,
        positive: data.sets[name].map(([c]) => (PAIN.includes(c) ? 1 : 0)),
        folds: data.sets[name].map(([, set]) => FOLD_OF_SET[set - 1]),
      })),
    });
    const third = toArray(curves.S2_3P);
    const layerCurve = toArray(curves.S2_1P).map((x, i) => (x + third[i]) / 2);
    const extractLayer = argmax(layerCurve);
    await engine.steering('drop', {name: 'S2_3P'});

    // 2. The other sentence sets are only needed at that layer.
    for (const set of Object.keys(data.sets)) {
      if (!set.startsWith('S2_')) {
        await b.capture(set, prompts(set), [extractLayer]);
      }
    }
    await b.captureNeutral();

    const candidates = candidateLayers(b.nLayers, extractLayer);
    const chooseLayer = (norm: number) =>
      pickSteeringLayer(norm, b.residualNorms, candidates);

    const dials: BuiltDial[] = [];
    for (const {id, positive, baseline} of PAIN_AXIS_RECIPES) {
      const quality =
        id === 'pain_s2'
          ? layerCurve[extractLayer]
          : await b.quality(positive, baseline, extractLayer);
      dials.push(
        await b.build(
          id,
          'paper',
          extractLayer,
          {positive, baseline, variance: VARIANCE},
          chooseLayer,
          quality,
        ),
      );
    }
    // Control: a random direction exactly as strong as the main pain dial.
    dials.push(
      await b.build(
        'random',
        'paper',
        extractLayer,
        {random_norm: dials[0].norm, seed: 42},
        chooseLayer,
      ),
    );
    return {extractLayer, layerCurve, dials};
  } finally {
    await engine.steering('drop').catch(() => undefined);
  }
}

/** Value 1 of a dial with its own baseline, as a share of the model's signal. */
const CONTRAST_RATIO = 0.3;

/**
 * Builds dials from plain sentences. Those measured against neutral text follow the
 * paper's layer choice; those with their own baseline act in the middle of the model.
 */
export async function buildTextDials(
  engine: SteeringEngine,
  outDir: string,
  meta: ModelMeta,
  recipes: TextRecipe[],
  painExtractLayer: number,
  onProgress?: (fraction: number) => void,
  onDial?: (dial: BuiltDial) => void,
): Promise<BuiltDial[]> {
  const neutralD = POOLED_SETS.flatMap(set =>
    data.sets[set].filter(([c]) => c === 'D').map(s => s[2]),
  );
  const total =
    NEUTRAL_PROMPTS.length +
    neutralD.length +
    recipes.reduce(
      (n, r) => n + r.positive.length + (r.baseline?.length ?? 0),
      0,
    );
  const b = new Builder(engine, outDir, meta, total, onProgress);
  const dials: BuiltDial[] = [];
  try {
    await b.captureNeutral();
    await b.capture('neutralD', neutralD, [painExtractLayer]);
    const middle = Math.max(1, Math.trunc(b.nLayers * 0.55));
    const candidates = candidateLayers(b.nLayers, painExtractLayer);

    for (const r of recipes) {
      const layer = r.baseline ? middle : painExtractLayer;
      await b.capture('pos', r.positive, [layer]);
      if (r.baseline) {
        await b.capture('neg', r.baseline, [layer]);
      }
      const positive = [{name: 'pos'}];
      const baseline = [{name: r.baseline ? 'neg' : 'neutralD'}];
      const dial = await b.build(
        r.id,
        r.group,
        layer,
        {
          positive,
          baseline,
          variance: VARIANCE,
          ...(r.baseline && {
            norm_target: CONTRAST_RATIO * b.residualNorms[middle],
          }),
        },
        norm =>
          r.baseline
            ? middle
            : pickSteeringLayer(norm, b.residualNorms, candidates),
        await b.quality(positive, baseline, layer),
      );
      dials.push(dial);
      onDial?.(dial);
    }
    return dials;
  } finally {
    await engine.steering('drop').catch(() => undefined);
  }
}
