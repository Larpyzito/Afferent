import {analyse, transformRows} from '../analysis';
import {STUDY_SCREEN} from '../templates';
import type {Experiment} from '../types';

const base: Experiment = {
  format: 1,
  id: 'a',
  name: 'a',
  textFormat: 'raw',
  seed: 3,
  phases: [],
};

const rows = [
  ...Array.from({length: 20}, (_, i) => ({
    cell: 'pain',
    press: 2 + (i % 4) * 0.1,
    chose: i % 4 !== 0,
  })),
  ...Array.from({length: 20}, (_, i) => ({
    cell: 'none',
    press: -1 + (i % 4) * 0.1,
    chose: i % 2 === 0,
  })),
];

describe('analysis', () => {
  it('averages, shares and differences with intervals, and judges hypotheses', () => {
    const exp: Experiment = {
      ...base,
      analysis: [
        {type: 'mean', name: 'press', value: 'press', by: ['cell']},
        {type: 'rate', name: 'chose', value: 'chose', by: ['cell']},
        {
          type: 'difference',
          name: 'pain_vs_none',
          value: 'press',
          a: "cell == 'pain'",
          b: "cell == 'none'",
        },
      ],
      hypotheses: [
        {
          id: 'H1',
          statement: 'Pain raises pressing',
          rule: 'pain_vs_none.lo > 0',
        },
        {
          id: 'H2',
          statement: 'Pain lowers pressing',
          rule: 'pain_vs_none.hi < 0',
        },
        {id: 'H3', statement: 'Broken rule', rule: 'missing.lo > 0'},
      ],
    };
    const a = analyse(exp, rows);
    expect((a.values.press as any).pain.mean).toBeCloseTo(2.15);
    expect((a.values.chose as any).none.mean).toBe(0.5);
    expect((a.values.pain_vs_none as any).diff).toBeCloseTo(3);
    expect(a.lines).toContain('chose, pain: 75% [55, 90] of 20');
    expect(a.verdicts.map(v => v.verdict)).toEqual([
      'supported',
      'not supported',
      'not checked',
    ]);
  });

  it('gives the same z-scores the self-other screen always saved', () => {
    const raw = [
      {id: 'a', category: 'x', stratum: 's', pain_s2: 1, fear: 4},
      {id: 'b', category: 'x', stratum: 's', pain_s2: 3, fear: 4},
      {id: 'c', category: 'y', stratum: 's', pain_s2: 8, fear: 1},
    ];
    const z = transformRows(STUDY_SCREEN, raw);
    const xs = [1, 3, 8];
    const m = 4;
    const sd = Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / 3);
    expect(z[2]).toEqual({
      id: 'c',
      category: 'y',
      stratum: 's',
      pain_s2_z: Number(((8 - m) / (sd + 1e-8)).toFixed(4)),
      fear_z: expect.any(Number),
    });
    expect(Object.keys(z[0])).toEqual([
      'id',
      'category',
      'stratum',
      'pain_s2_z',
      'fear_z',
    ]);
  });
});
