/**
 * The format check: finds mistakes in an experiment before it runs, and says exactly
 * where each one is. It reads the file only; nothing here touches the model.
 */
import {BUILT_INS, Expr, templateExpressions} from './expr';
import type {Experiment, Phase, Step} from './types';
import {FORMAT_VERSION, STEP_INFO} from './types';

export interface Problem {
  where: string;
  message: string;
  /** Errors stop a run; warnings do not. */
  level: 'error' | 'warning';
}

/** Functions the runner adds to the built-in ones. */
const RUNNER_FUNCTIONS = [
  'random',
  'randint',
  'reseed',
  'shuffle',
  'dialsIn',
  'hasDial',
];
const KNOWN_FUNCTIONS = new Set([
  ...Object.keys(BUILT_INS),
  ...RUNNER_FUNCTIONS,
]);
/** Variables every trial has. */
const ALWAYS = ['run', 'dials', 'layers', 'cell', 'repeat', 'phase'];
const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

type Field = {
  key: string;
  kind: 'expr' | 'template' | 'exprs' | 'templates' | 'pairs';
};

/** Which fields of each step hold expressions or templates. */
const FIELDS: Record<string, Field[]> = {
  setDials: [],
  setLora: [],
  fresh: [],
  message: [{key: 'text', kind: 'template'}],
  generate: [
    {key: 'maxTokens', kind: 'expr'},
    {key: 'prompt', kind: 'template'},
  ],
  choose: [
    {key: 'answers', kind: 'templates'},
    {key: 'prompt', kind: 'template'},
  ],
  readDial: [
    {key: 'dials', kind: 'expr'},
    {key: 'text', kind: 'template'},
    {key: 'messages', kind: 'expr'},
  ],
  compute: [{key: 'set', kind: 'pairs'}],
  if: [{key: 'when', kind: 'expr'}],
  repeat: [
    {key: 'times', kind: 'expr'},
    {key: 'until', kind: 'expr'},
  ],
  forEach: [{key: 'in', kind: 'expr'}],
  call: [],
  calibrate: [
    {key: 'dial', kind: 'template'},
    {key: 'doses', kind: 'expr'},
    {key: 'prompts', kind: 'expr'},
    {key: 'maxTokens', kind: 'expr'},
    {key: 'threshold', kind: 'expr'},
    {key: 'fraction', kind: 'expr'},
  ],
  record: [
    {key: 'fields', kind: 'pairs'},
    {key: 'spread', kind: 'expr'},
    {key: 'after', kind: 'pairs'},
  ],
  fail: [
    {key: 'when', kind: 'expr'},
    {key: 'message', kind: 'template'},
  ],
  buildDial: [
    {key: 'id', kind: 'template'},
    {key: 'positive', kind: 'expr'},
    {key: 'baseline', kind: 'expr'},
    {key: 'layer', kind: 'expr'},
  ],
  randomDial: [
    {key: 'id', kind: 'template'},
    {key: 'like', kind: 'template'},
    {key: 'seed', kind: 'expr'},
  ],
  separateDial: [
    {key: 'id', kind: 'template'},
    {key: 'from', kind: 'template'},
    {key: 'against', kind: 'templates'},
  ],
  code: [],
};

const REQUIRED: Record<string, string[]> = {
  message: ['role', 'text'],
  generate: ['save', 'maxTokens'],
  choose: ['save', 'answers'],
  readDial: ['save', 'dials'],
  if: ['when'],
  repeat: ['times'],
  forEach: ['in', 'as'],
  call: ['block'],
  calibrate: [
    'save',
    'dial',
    'doses',
    'prompts',
    'maxTokens',
    'threshold',
    'fraction',
  ],
  fail: ['when', 'message'],
  buildDial: ['id', 'positive', 'baseline', 'layer', 'scale'],
  randomDial: ['id', 'like', 'seed'],
  separateDial: ['id', 'from', 'against'],
  code: ['source'],
};

/** Names a step gives values to. */
function assigned(s: Step): string[] {
  switch (s.type) {
    case 'generate':
    case 'choose':
    case 'readDial':
    case 'calibrate':
      return [s.save];
    case 'compute':
      return s.set.map(([n]) => n);
    case 'repeat':
      return s.counter ? [s.counter] : [];
    case 'forEach':
      return [s.as, ...(s.index ? [s.index] : [])];
    default:
      return [];
  }
}

function walk(
  steps: Step[],
  visit: (s: Step, where: string) => void,
  where: string,
) {
  steps.forEach((s, i) => {
    const here = `${where} › step ${i + 1} (${STEP_INFO[s.type]?.label ?? s.type})`;
    visit(s, here);
    if (s.type === 'if') {
      walk(s.then ?? [], visit, `${here} › then`);
      walk(s.else ?? [], visit, `${here} › else`);
    } else if (s.type === 'repeat' || s.type === 'forEach') {
      walk(s.steps ?? [], visit, here);
    }
  });
}

/** Every list of steps in the experiment, with where it is. */
function stepLists(exp: Experiment): Array<[string, Step[]]> {
  return [
    ['Setup', exp.setup ?? []],
    ...exp.phases.map((p, i): [string, Step[]] => [
      `Stage ${i + 1} (${p.name})`,
      p.trial ?? [],
    ]),
    ...Object.entries(exp.blocks ?? {}).map(([n, b]): [string, Step[]] => [
      `Block ${n}`,
      b,
    ]),
  ];
}

export function checkExperiment(exp: Experiment): Problem[] {
  const problems: Problem[] = [];
  const err = (where: string, message: string) =>
    problems.push({where, message, level: 'error'});
  const warn = (where: string, message: string) =>
    problems.push({where, message, level: 'warning'});

  if (exp.format !== FORMAT_VERSION) {
    err(
      'File',
      `This file is format ${exp.format}; this app reads format ${FORMAT_VERSION}`,
    );
  }
  if (!exp.name?.trim()) {
    err('Settings', 'The experiment needs a name');
  }
  if (!exp.phases?.length) {
    err('Stages', 'There must be at least one stage');
  }

  // Every name that is ever given a value.
  const known = new Set<string>([
    ...ALWAYS,
    ...Object.keys(exp.data ?? {}),
    ...(exp.inputs ?? []).map(i => i.name),
  ]);
  for (const [, steps] of stepLists(exp)) {
    walk(steps, s => assigned(s).forEach(n => known.add(n)), '');
  }
  for (const p of exp.phases ?? []) {
    for (const f of p.factors ?? []) {
      known.add(f.name);
      known.add(`${f.name}_index`);
    }
  }

  const checkExpr = (
    where: string,
    source: string | undefined,
    what: string,
    extra: string[] = [],
  ) => {
    if (source === undefined || source === '') {
      return;
    }
    try {
      const e = new Expr(source);
      for (const f of e.functions()) {
        if (!KNOWN_FUNCTIONS.has(f)) {
          err(where, `${what}: there is no function "${f}"`);
        }
      }
      for (const v of e.variables()) {
        if (!known.has(v) && !extra.includes(v)) {
          warn(where, `${what}: "${v}" is never given a value`);
        }
      }
    } catch (e) {
      err(where, `${what}: ${(e as Error).message}`);
    }
  };
  const checkTemplate = (
    where: string,
    text: string | undefined,
    what: string,
  ) => {
    if (!text) {
      return;
    }
    const opens = (text.match(/\{\{/g) ?? []).length;
    const closes = (text.match(/\}\}/g) ?? []).length;
    if (opens > closes) {
      err(where, `${what}: a {{ is never closed`);
    }
    templateExpressions(text).forEach(e => checkExpr(where, e, what));
  };

  const blockNames = new Set(Object.keys(exp.blocks ?? {}));
  for (const [label, steps] of stepLists(exp)) {
    walk(
      steps,
      (s, where) => {
        if (!STEP_INFO[s.type as keyof typeof STEP_INFO]) {
          err(where, `Unknown step "${s.type}"`);
          return;
        }
        for (const key of REQUIRED[s.type] ?? []) {
          const v = (s as unknown as Record<string, unknown>)[key];
          if (
            v === undefined ||
            v === '' ||
            (Array.isArray(v) && v.length === 0)
          ) {
            err(where, `"${key}" is missing`);
          }
        }
        for (const n of assigned(s)) {
          if (
            n &&
            !NAME.test(n) &&
            !(s.type === 'compute' && /^run\.[A-Za-z_]\w*$/.test(n))
          ) {
            err(
              where,
              `"${n}" is not a usable name: letters, digits and _ only, not starting with a digit`,
            );
          }
        }
        const rec = s as unknown as Record<string, unknown>;
        for (const f of FIELDS[s.type] ?? []) {
          const v = rec[f.key];
          if (f.kind === 'expr') {
            checkExpr(where, v as string, f.key);
          } else if (f.kind === 'template') {
            checkTemplate(where, v as string, f.key);
          } else if (f.kind === 'templates') {
            (v as string[] | undefined)?.forEach(t =>
              checkTemplate(where, t, f.key),
            );
          } else if (f.kind === 'pairs') {
            (v as Array<[string, string]> | undefined)?.forEach(([n, e]) =>
              checkExpr(where, e, n || f.key),
            );
          }
        }
        if (s.type === 'setDials') {
          s.dials.forEach(d => {
            checkTemplate(where, d.dial, 'dial');
            checkExpr(where, d.dose, 'dose');
          });
        }
        if (s.type === 'setLora') {
          s.loras.forEach(l => checkExpr(where, l.scale, 'strength'));
        }
        if (s.type === 'generate' && s.sampling?.seed) {
          checkExpr(where, s.sampling.seed, 'seed');
        }
        if (s.type === 'call' && !blockNames.has(s.block)) {
          err(where, `There is no block "${s.block}"`);
        }
        if (
          s.type === 'repeat' &&
          /^\d+$/.test(s.times) &&
          Number(s.times) > 1e6
        ) {
          err(where, 'Repeat is limited to a million passes');
        }
        if (s.type === 'choose' && s.answers.length < 2) {
          err(where, 'Choose needs at least two answers');
        }
        if (
          s.type === 'generate' &&
          /^\d+$/.test(s.maxTokens) &&
          Number(s.maxTokens) > 4096
        ) {
          warn(
            where,
            'Replies over 4096 tokens may not fit the model’s memory',
          );
        }
        if (s.type === 'record' && label === 'Setup') {
          warn(
            where,
            'Rows recorded in Setup are saved once, before any stage',
          );
        }
      },
      label,
    );
  }

  (exp.phases ?? []).forEach((p: Phase, i) => {
    const where = `Stage ${i + 1} (${p.name})`;
    if (!p.name?.trim()) {
      err(where, 'The stage needs a name');
    }
    if (exp.phases.filter(q => q.name === p.name).length > 1) {
      err(where, 'Two stages have this name');
    }
    for (const f of p.factors ?? []) {
      if (!NAME.test(f.name)) {
        err(where, `"${f.name}" is not a usable factor name`);
      }
      if (typeof f.values === 'string') {
        checkExpr(where, f.values, `factor ${f.name}`);
      } else if (!Array.isArray(f.values) || f.values.length === 0) {
        err(where, `Factor ${f.name} has no values`);
      }
    }
    checkExpr(where, p.repeats, 'trials per cell');
    checkExpr(where, p.cellName, 'cell name');
    if (!p.trial?.length) {
      warn(where, 'This stage has no steps');
    }
  });

  for (const a of exp.analysis ?? []) {
    const where = `Analysis › ${a.name}`;
    if (a.type === 'zscore') {
      checkExpr(where, a.columns, 'columns', ['columns']);
    } else {
      // Row expressions read the columns, which only exist once there are results.
      const rowCheck = (source: string | undefined, what: string) => {
        if (!source) {
          return;
        }
        try {
          new Expr(source).functions().forEach(f => {
            if (!KNOWN_FUNCTIONS.has(f)) {
              err(where, `${what}: there is no function "${f}"`);
            }
          });
        } catch (e) {
          err(where, `${what}: ${(e as Error).message}`);
        }
      };
      rowCheck(a.value, 'value');
      if (a.type === 'difference') {
        rowCheck(a.a, 'group A');
        rowCheck(a.b, 'group B');
      } else {
        rowCheck(a.where, 'which rows');
      }
    }
  }
  const analysisNames = new Set((exp.analysis ?? []).map(a => a.name));
  for (const h of exp.hypotheses ?? []) {
    const where = `Hypothesis ${h.id}`;
    try {
      const e = new Expr(h.rule);
      for (const v of e.variables()) {
        if (!analysisNames.has(v)) {
          err(where, `The rule reads "${v}", which is not an analysis`);
        }
      }
    } catch (e) {
      err(where, (e as Error).message);
    }
  }
  return problems;
}

/** True if any step anywhere is a Code step. */
export const hasCode = (exp: Experiment) => {
  let found = false;
  for (const [, steps] of stepLists(exp)) {
    walk(steps, s => (found ||= s.type === 'code'), '');
  }
  return found;
};

/** Every Code step's source, for the "contains code" view. */
export const codeOf = (exp: Experiment) => {
  const out: Array<{where: string; source: string}> = [];
  for (const [label, steps] of stepLists(exp)) {
    walk(
      steps,
      (s, where) => {
        if (s.type === 'code') {
          out.push({where, source: s.source});
        }
      },
      label,
    );
  }
  return out;
};

/** Reads an experiment file someone shared, with the problems it has. */
export function parseExperimentFile(text: string): {
  experiment?: Experiment;
  problems: Problem[];
} {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    return {
      problems: [
        {
          where: 'File',
          message: `Not a JSON file: ${(e as Error).message}`,
          level: 'error',
        },
      ],
    };
  }
  const exp = raw as Experiment;
  if (!exp || typeof exp !== 'object' || !Array.isArray(exp.phases)) {
    return {
      problems: [
        {
          where: 'File',
          message: 'This is not an experiment file',
          level: 'error',
        },
      ],
    };
  }
  return {experiment: exp, problems: checkExperiment(exp)};
}
