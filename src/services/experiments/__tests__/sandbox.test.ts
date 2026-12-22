import vm from 'vm';

import {makeSandbox} from '../sandbox';
import {
  dryEngine,
  dryRun,
  parseResults,
  runExperiment,
  Sandbox,
} from '../runner';
import {DATASETS} from '../datasets';
import type {Experiment} from '../types';

/** Stands in for the isolated engine: runs the code in a fresh Node context. */
const nodeSandbox: Sandbox = {
  async run(source, vars, api) {
    const ctx: Record<string, unknown> = {
      vars: JSON.parse(JSON.stringify(vars)),
    };
    for (const k of Object.keys(api)) {
      ctx[k] = (a: unknown) => (api as any)[k](a);
    }
    vm.createContext(ctx);
    await vm.runInContext(`(async () => {\n${source}\n})()`, ctx, {
      timeout: 1000,
    });
    return ctx.vars as any;
  },
};

const exp = (code: string, extra: Partial<Experiment> = {}): Experiment => ({
  format: 1,
  id: 't',
  name: 't',
  textFormat: 'raw',
  seed: 1,
  phases: [
    {
      name: 'p',
      factors: [{name: 'n', values: [1, 2]}],
      trial: [
        {type: 'compute', set: [['before', 'n * 10']]},
        {type: 'code', source: code},
        {
          type: 'record',
          fields: [
            ['n', 'n'],
            ['after', 'after'],
          ],
        },
      ],
    },
  ],
  ...extra,
});

describe('code steps', () => {
  it('read and change variables, call the model and record rows', async () => {
    const r = await dryRun({
      experiment: exp(
        "const reply = await generate({prompt: 'Hi ' + vars.n, maxTokens: 5});\nvars.after = vars.before + 1;\nrecord({reply, seen: vars.n});\nawait setDials([{dial: 'pain_s2', dose: 2}]);",
      ),
      dials: [],
      dialDir: '/x',
      datasets: DATASETS,
      sandbox: nodeSandbox,
    });
    expect(r.rows).toEqual([
      {reply: '', seen: 1},
      {n: 1, after: 11},
      {reply: '', seen: 2},
      {n: 2, after: 21},
    ]);
    expect(
      r.traces.filter(t => t.kind === 'generate').map(t => t.text),
    ).toEqual(['Hi 1', 'Hi 2']);
    expect(
      r.traces.some(
        t => t.kind === 'dials' && t.text.includes('pain_s2 add 2'),
      ),
    ).toBe(true);
  });

  it('pass text from code to the model exactly, braces and all', async () => {
    const r = await dryRun({
      experiment: exp(
        "vars.after = 0; await generate({prompt: 'A {{not a template}} \\u00e9 😀'});",
      ),
      dials: [],
      dialDir: '/x',
      datasets: DATASETS,
      sandbox: nodeSandbox,
    });
    expect(r.traces.find(t => t.kind === 'generate')?.text).toBe(
      'A {{not a template}} é 😀',
    );
  });

  it('keep run-wide values across trials, and resume them', async () => {
    let text = '';
    const e = exp(
      'vars.run.total = (vars.run.total || 0) + vars.n; vars.after = vars.run.total;',
    );
    const opts = {
      experiment: e,
      engine: dryEngine(),
      dials: [],
      dialDir: '/x',
      datasets: DATASETS,
      sandbox: nodeSandbox,
      results: {
        read: async () => text,
        append: async (l: string) => void (text += `${l}\n`),
      },
    };
    await runExperiment(opts);
    expect(parseResults(text).rows.map(r => r.after)).toEqual([1, 3]);
  });

  it('say which step failed', async () => {
    await expect(
      dryRun({
        experiment: exp("throw new Error('bad input')"),
        dials: [],
        dialDir: '/x',
        datasets: DATASETS,
        sandbox: nodeSandbox,
      }),
    ).rejects.toThrow(
      'p › 1 › trial 1 › trial step 2 (Code): The code stopped: bad input',
    );
  });

  it('cannot run without a sandbox', async () => {
    await expect(
      dryRun({
        experiment: exp('vars.after = 1'),
        dials: [],
        dialDir: '/x',
        datasets: DATASETS,
      }),
    ).rejects.toThrow('Code steps need the sandbox');
  });
});

describe('the app end of the sandbox', () => {
  it('answers only the calls on its list', async () => {
    const replies: Array<[number, string, boolean]> = [];
    let listener: (x: any) => void = () => {};
    const native = {
      reply: (id: number, value: string, isError: boolean) =>
        replies.push([id, value, isError]),
      abort: jest.fn(),
      run: async () => {
        listener({id: 1, name: 'random', args: 'null'});
        listener({id: 2, name: 'readFile', args: '"/data"'});
        await new Promise(r => setTimeout(r, 0));
        return JSON.stringify({vars: {x: 1}});
      },
    };
    const sb = makeSandbox(native, {
      addListener: (_e, f) => {
        listener = f;
        return {remove: () => (listener = () => {})};
      },
    });
    const api: any = {random: async () => 0.5};
    const out = await sb.run('code', {}, api, {timeMs: 1000, memoryMb: 16});
    expect(out).toEqual({x: 1});
    expect(replies).toEqual([
      [2, 'There is no "readFile" for code to call', true],
      [1, '0.5', false],
    ]);
  });

  it('reports the sandbox’s own errors', async () => {
    const sb = makeSandbox(
      {
        reply: jest.fn(),
        abort: jest.fn(),
        run: async () =>
          JSON.stringify({error: 'The code ran past its time limit of 1 s'}),
      },
      {addListener: () => ({remove: () => {}})},
    );
    await expect(
      sb.run('while(1){}', {}, {} as any, {timeMs: 1000, memoryMb: 16}),
    ).rejects.toThrow('time limit');
  });
});
