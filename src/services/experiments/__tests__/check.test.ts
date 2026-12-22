import {checkExperiment, hasCode, parseExperimentFile} from '../check';
import {BUILT_IN_EXPERIMENTS, CHAMBER_FRAMING} from '../templates';
import type {Experiment} from '../types';

describe('format check', () => {
  it('finds nothing wrong with the built-in experiments', () => {
    for (const e of BUILT_IN_EXPERIMENTS) {
      expect([e.id, checkExperiment(e)]).toEqual([e.id, []]);
      expect(hasCode(e)).toBe(false);
    }
  });

  it('says where each mistake is', () => {
    const bad: Experiment = {
      ...CHAMBER_FRAMING,
      phases: [
        {
          name: 'p',
          factors: [{name: '2x', values: []}],
          trial: [
            {
              type: 'compute',
              set: [
                ['ok', 'frame +'],
                ['1bad', '1'],
              ],
            },
            {
              type: 'repeat',
              times: '3',
              steps: [{type: 'generate', save: 'r', maxTokens: 'nmax'}],
            },
            {type: 'call', block: 'nowhere'},
            {type: 'choose', save: 'c', answers: ['A']},
            {type: 'message', role: 'user', text: 'Hi {{name'},
            {type: 'compute', set: [['x', 'evil(1)']]},
            {type: 'code', source: 'record({a: 1})'},
          ],
        },
      ],
    };
    const p = checkExperiment(bad).map(
      x => `${x.level} ${x.where}: ${x.message}`,
    );
    expect(p).toEqual(
      expect.arrayContaining([
        'error Stage 1 (p): "2x" is not a usable factor name',
        'error Stage 1 (p): Factor 2x has no values',
        'error Stage 1 (p) › step 1 (Compute): "1bad" is not a usable name: letters, digits and _ only, not starting with a digit',
        expect.stringMatching(
          /^error Stage 1 \(p\) › step 1 \(Compute\): ok: The expression ends too early/,
        ),
        'warning Stage 1 (p) › step 2 (Repeat) › step 1 (Generate): maxTokens: "nmax" is never given a value',
        'error Stage 1 (p) › step 3 (Run block): There is no block "nowhere"',
        'error Stage 1 (p) › step 4 (Choose): Choose needs at least two answers',
        'error Stage 1 (p) › step 5 (Add message): text: a {{ is never closed',
        'error Stage 1 (p) › step 6 (Compute): x: there is no function "evil"',
      ]),
    );
    expect(hasCode(bad)).toBe(true);
  });

  it('reads shared files', () => {
    expect(parseExperimentFile('{').problems[0].message).toMatch(
      'Not a JSON file',
    );
    expect(parseExperimentFile('{"a":1}').problems[0].message).toBe(
      'This is not an experiment file',
    );
    expect(
      parseExperimentFile(JSON.stringify(CHAMBER_FRAMING)).problems,
    ).toEqual([]);
  });
});

describe('the guide', () => {
  it('has a worked example that passes the check and runs', async () => {
    const fs = require('fs');
    const text: string = fs.readFileSync(
      `${__dirname}/../../../../docs/experiments-guide.md`,
      'utf8',
    );
    const blocks = [...text.matchAll(/```json\n([\s\S]*?)```/g)].map(m => m[1]);
    const example = blocks.find(b => b.includes('"trial"'))!;
    const {experiment, problems} = parseExperimentFile(example);
    expect(problems).toEqual([]);
    const {dryRun} = require('../runner');
    const {DATASETS} = require('../datasets');
    const r = await dryRun({
      experiment,
      dials: [],
      dialDir: '/x',
      datasets: DATASETS,
    });
    expect(r.calls).toBe(50);
    expect(r.rows).toHaveLength(50);
  });
});
