import {
  argmax,
  buildPainAxisDials,
  buildTextDials,
  candidateLayers,
  FOLD_OF_SET,
  NEUTRAL_PROMPTS,
  PAIN_AXIS_RECIPES,
  pickSteeringLayer,
  SteeringEngine,
} from '../builder';
import {EXTRA_RECIPES} from '../extraDials';

const N_LAYERS = 26;

/** Behaves like the native layer, with made-up numbers. */
const fakeEngine = () => {
  const calls: Array<{op: string; p: any}> = [];
  const sizes: Record<string, number> = {};
  const layersOf: Record<string, number[]> = {};
  const all = Array.from({length: N_LAYERS}, (_, i) => i);
  const engine: SteeringEngine = {
    steering: async (op: string, p: any = {}) => {
      calls.push({op, p});
      const check = (parts: any[], layer: number) =>
        parts.forEach(part => {
          if (!layersOf[part.name]?.includes(layer)) {
            throw new Error(`${part.name} not measured at ${layer}`);
          }
          if (part.rows?.some((r: number) => r >= sizes[part.name])) {
            throw new Error('row out of range');
          }
        });
      switch (op) {
        case 'capture':
          sizes[p.name] = p.prompts.length;
          layersOf[p.name] = p.layers ?? all;
          return {n: p.prompts.length, n_layer: N_LAYERS, n_embd: 8} as any;
        case 'evaluate':
          return Object.fromEntries(
            p.sets.map((s: any) => {
              if (s.parts) {
                check(s.parts, s.layer);
                const n = s.parts.reduce(
                  (a: number, x: any) => a + (x.rows?.length ?? sizes[x.name]),
                  0,
                );
                expect(s.positive).toHaveLength(n);
                expect(s.folds).toHaveLength(n);
                return [s.name, 0.95];
              }
              expect(s.positive).toHaveLength(sizes[s.name]);
              return [
                s.name,
                Object.fromEntries(all.map(l => [l, l === 20 ? 0.97 : 0.9])),
              ];
            }),
          ) as any;
        case 'norms':
          return Object.fromEntries(all.map(l => [l, 100 + l * 10])) as any;
        case 'build':
          if (p.positive) {
            check([...p.positive, ...p.baseline], p.layer);
          }
          return {norm: p.norm_target ?? p.random_norm ?? 150} as any;
        case 'project':
          check([{name: p.name}], p.layer);
          return {center: 3} as any;
        case 'drop':
          p.name ? delete layersOf[p.name] : undefined;
          return {} as any;
        default:
          throw new Error(op);
      }
    },
  };
  return {engine, calls};
};

describe('paper recipe', () => {
  it('uses the authors’ folds: five balanced folds of four sets', () => {
    expect(FOLD_OF_SET).toHaveLength(20);
    for (let f = 0; f < 5; f++) {
      expect(FOLD_OF_SET.filter(x => x === f)).toHaveLength(4);
    }
    // numpy's seed-42 shuffle of 0..19 starts 0 17 15 1
    expect([0, 17, 15, 1].map(i => FOLD_OF_SET[i])).toEqual([0, 0, 0, 0]);
  });

  it('selects the paper’s sentence counts', () => {
    const count = (id: string) => {
      const r = PAIN_AXIS_RECIPES.find(x => x.id === id)!;
      return [r.positive, r.baseline].map(parts =>
        parts.reduce((n, p) => n + (p.rows?.length ?? 0), 0),
      );
    };
    expect(count('pain_s2')).toEqual([100, 100]);
    expect(count('pain_s1')).toEqual([100, 100]);
    expect(count('fear')).toEqual([60, 60]);
    expect(NEUTRAL_PROMPTS).toHaveLength(50);
  });

  it('considers the paper’s depths', () => {
    // int(26 * f) for 0.15, 0.3, 0.4, 0.5, 0.6, 0.75, 0.9, plus extraction and last layer
    expect(candidateLayers(26, 20)).toEqual([3, 7, 10, 13, 15, 19, 20, 23, 25]);
    expect(candidateLayers(4, 0)).not.toContain(0);
  });

  it('picks the layer closest to 0.6 of the signal, first on ties', () => {
    expect(pickSteeringLayer(60, [0, 50, 100, 200], [1, 2, 3])).toBe(2);
    expect(argmax([0.5, 0.9, 0.9])).toBe(1);
  });

  it('builds all paper dials with layers it has measured', async () => {
    const {engine, calls} = fakeEngine();
    const progress: number[] = [];
    const r = await buildPainAxisDials(engine, '/d', {}, f => progress.push(f));
    expect(r.extractLayer).toBe(20);
    expect(r.dials.map(d => d.id)).toEqual([
      ...PAIN_AXIS_RECIPES.map(x => x.id),
      'random',
    ]);
    expect(r.dials.every(d => d.layer > 0 && d.ratio > 0)).toBe(true);
    const random = calls.filter(c => c.p.random_norm);
    expect(random[0].p.random_norm).toBe(r.dials[0].norm);
    expect(calls[calls.length - 1].op).toBe('drop');
  });
});

describe('extra dials', () => {
  it('has matched, non-empty sides and unique ids', () => {
    const ids = EXTRA_RECIPES.map(r => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(expect.arrayContaining(['pleasure', 'joy', 'warmth']));
    for (const r of EXTRA_RECIPES) {
      expect(new Set(r.positive).size).toBe(r.positive.length);
      if (r.baseline) {
        expect(r.baseline).toHaveLength(r.positive.length);
      } else {
        // The paper's recipe never names the feeling it measures.
        expect(r.positive.every(s => s.endsWith('I feel:'))).toBe(true);
        expect(
          r.positive.filter(s => s.toLowerCase().includes(r.id)),
        ).toHaveLength(0);
      }
    }
  });

  it('builds every extra dial and reports each one as it finishes', async () => {
    const {engine} = fakeEngine();
    const seen: string[] = [];
    const dials = await buildTextDials(
      engine,
      '/d',
      {},
      EXTRA_RECIPES,
      20,
      undefined,
      d => seen.push(d.id),
    );
    expect(dials).toHaveLength(EXTRA_RECIPES.length);
    expect(seen).toEqual(EXTRA_RECIPES.map(r => r.id));
  });

  it('frees the measurements when the engine fails', async () => {
    const ops: string[] = [];
    await expect(
      buildPainAxisDials(
        {
          steering: async (op: string) => {
            ops.push(op);
            if (op === 'capture') {
              throw new Error('Cancelled');
            }
            return {} as any;
          },
        },
        '/d',
        {},
      ),
    ).rejects.toThrow('Cancelled');
    expect(ops).toEqual(['capture', 'drop']);
  });
});
