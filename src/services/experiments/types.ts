/**
 * The experiment file format. One JSON file holds everything an experiment needs.
 *
 * Fields marked "template" are text with {{expressions}} in it; fields marked "expr" are
 * a single expression (see expr.ts). Both read only the experiment's own variables.
 */
import type {Value} from './expr';

export const FORMAT_VERSION = 1;

export type DialMode = 'add' | 'add_last' | 'clamp' | 'remove';
export type Role = 'system' | 'user' | 'assistant';

export interface Sampling {
  /** 0 = always the likeliest token. */
  temperature?: number;
  top_k?: number;
  top_p?: number;
  min_p?: number;
  penalty_repeat?: number;
  /** expr. Default: the experiment's seed. */
  seed?: string;
}

interface Base {
  /** A short note shown on the step's card. */
  note?: string;
}

export interface SetDialsStep extends Base {
  type: 'setDials';
  /** Empty: every dial off. A dose of 0 also leaves that dial off. */
  dials: Array<{
    /** template: a dial id, e.g. pain_s2, chamber_pain_orth, or one built in this experiment */
    dial: string;
    /** expr */
    dose: string;
    /** Default: add_last for chamber dials, add for the rest. */
    mode?: DialMode;
  }>;
  /** new: only text the model writes from now on. whole: every position. Default whole. */
  timing?: 'new' | 'whole';
}

export interface SetLoraStep extends Base {
  type: 'setLora';
  /** Adapters by name, as added on the Dials screen. Empty: none. */
  loras: Array<{name: string; scale: string}>;
}

export interface FreshStep extends Base {
  type: 'fresh';
  /** Also empty the conversation built up by message steps. Default true. */
  conversation?: boolean;
}

export interface MessageStep extends Base {
  type: 'message';
  role: Role;
  /** template */
  text: string;
}

export interface GenerateStep extends Base {
  type: 'generate';
  save: string;
  /** expr */
  maxTokens: string;
  /** template. If set, exactly this text is the prompt, and the conversation is left alone. */
  prompt?: string;
  sampling?: Sampling;
  stop?: string[];
  /** Add the reply to the conversation. Default true (not with prompt). */
  append?: boolean;
  /** Empty the model's memory first, as a fresh call. Default true. */
  fresh?: boolean;
}

export interface ChooseStep extends Base {
  type: 'choose';
  /** Saved as {answer, index, scores, probs, top}. */
  save: string;
  /** templates: answers of one token each */
  answers: string[];
  /** template. As in Generate. */
  prompt?: string;
  /** Score each answer by its first token only. */
  firstToken?: boolean;
  /** best: the highest score. sample: draw by probability. */
  pick?: 'best' | 'sample';
  /** For sample. Default 1. */
  temperature?: number;
  /** For sample: chance of a uniform pick instead. Default 0. */
  explore?: number;
  /** For sample: random stream to draw from. Default "main". */
  stream?: string;
  /** Add the chosen answer to the conversation. Default false. */
  append?: boolean;
}

export interface ReadDialStep extends Base {
  type: 'readDial';
  /** Saved as {dial id: reading}. */
  save: string;
  /** expr: a dial id or a list of them */
  dials: string;
  /** template. Default: the conversation so far. */
  text?: string;
  /** expr: a list of {role, content} to read in the model's chat format, instead of text */
  messages?: string;
}

export interface ComputeStep extends Base {
  type: 'compute';
  /** In order: name -> expr. A name starting with "run." keeps its value for the whole run. */
  set: Array<[string, string]>;
}

export interface IfStep extends Base {
  type: 'if';
  /** expr */
  when: string;
  then: Step[];
  else?: Step[];
}

export interface RepeatStep extends Base {
  type: 'repeat';
  /** expr: how many times at most */
  times: string;
  /** Counter variable, from 0. */
  counter?: string;
  /** expr: stop once true, checked after each pass. */
  until?: string;
  steps: Step[];
}

export interface ForEachStep extends Base {
  type: 'forEach';
  /** expr: a list */
  in: string;
  as: string;
  /** Position variable, from 0. */
  index?: string;
  steps: Step[];
}

export interface CallStep extends Base {
  type: 'call';
  /** A block from the experiment's blocks. */
  block: string;
}

export interface CalibrateStep extends Base {
  type: 'calibrate';
  /** Saved: the working dose. */
  save: string;
  /** template: the dial */
  dial: string;
  /** expr: a list of doses, climbed in order */
  doses: string;
  /** expr: a list of prompts */
  prompts: string;
  /** expr */
  maxTokens: string;
  /** expr: coherent while the mean loop score stays below this */
  threshold: string;
  /** expr: working dose = fraction x the largest coherent dose */
  fraction: string;
  mode?: DialMode;
  /** Also record a row per dose tried. Default true. */
  record?: boolean;
}

export interface RecordStep extends Base {
  type: 'record';
  /** column -> expr */
  fields: Array<[string, string]>;
  /** expr: an object whose fields are added after these, e.g. a cell's settings */
  spread?: string;
  /** Columns after the spread. */
  after?: Array<[string, string]>;
}

export interface FailStep extends Base {
  type: 'fail';
  /** expr: stop the run with an error when true */
  when: string;
  /** template */
  message: string;
}

export interface BuildDialStep extends Base {
  type: 'buildDial';
  /** template: the new dial's id, usable by later steps */
  id: string;
  /** expr: a list of sentences */
  positive: string;
  /** expr: a list of sentences */
  baseline: string;
  /** expr; can use `layers` (the model's layer count) */
  layer: string;
  /** raw: the plain difference of means. quarter: 1x is a quarter of the baseline's signal. */
  scale: 'raw' | 'quarter';
  /** Remove the baseline's main components up to this share of its variance (0 = none). */
  denoise?: number;
  /** paper: TransformerLens-style start token. tokenizer: the model's own. Default tokenizer. */
  bos?: 'paper' | 'tokenizer';
}

export interface RandomDialStep extends Base {
  type: 'randomDial';
  /** template */
  id: string;
  /** template: a dial whose strength and layer it copies */
  like: string;
  /** expr */
  seed: string;
}

export interface SeparateDialStep extends Base {
  type: 'separateDial';
  /** template */
  id: string;
  /** template */
  from: string;
  /** templates: dials whose directions are removed. The strength is kept. */
  against: string[];
}

export interface CodeStep extends Base {
  type: 'code';
  /** JavaScript, run in the sandbox. */
  source: string;
  /** Seconds of the code's own time, model time not counted. Default 10. */
  timeLimit?: number;
  /** Megabytes. Default 64. */
  memoryLimit?: number;
}

export type Step =
  | SetDialsStep
  | SetLoraStep
  | FreshStep
  | MessageStep
  | GenerateStep
  | ChooseStep
  | ReadDialStep
  | ComputeStep
  | IfStep
  | RepeatStep
  | ForEachStep
  | CallStep
  | CalibrateStep
  | RecordStep
  | FailStep
  | BuildDialStep
  | RandomDialStep
  | SeparateDialStep
  | CodeStep;

export type StepType = Step['type'];

export interface Factor {
  name: string;
  /** A list, or an expr giving one. */
  values: Value[] | string;
}

export interface Phase {
  name: string;
  /** Crossed into cells, first factor outermost. Each also sets <name>_index. */
  factors?: Factor[];
  /** expr: the cell's name in results. Default: the factor values joined. */
  cellName?: string;
  /** expr: trials per cell. Sets `repeat` (from 0). Default 1. */
  repeats?: string;
  trial: Step[];
}

export interface Input {
  name: string;
  label: string;
  kind: 'number' | 'dial' | 'choice';
  value: Value;
  min?: number;
  max?: number;
  step?: number;
  /** For choice. */
  options?: Array<{value: string; label: string}>;
  /** For dial: only dials of this group. */
  group?: string;
  help?: string;
}

export type AnalysisBlock =
  | {
      /** mean: average with a 95% interval. rate: share of rows where value is true. */
      type: 'mean' | 'rate';
      name: string;
      /** expr over a row */
      value: string;
      /** columns to group by */
      by?: string[];
      /** expr over a row: which rows count */
      where?: string;
    }
  | {
      /** mean(a) - mean(b), with a 95% interval */
      type: 'difference';
      name: string;
      value: string;
      /** exprs over a row: the two groups */
      a: string;
      b: string;
    }
  | {
      /** Adds <column>_z to each row, against all rows. */
      type: 'zscore';
      name: string;
      /** expr over a row: an object of numbers, or the column names as a list */
      columns: string;
      /** Also drop the original columns. */
      replace?: boolean;
    };

export interface Hypothesis {
  id: string;
  statement: string;
  /** expr over the analysis results, e.g. pain_vs_base.lo > 0 */
  rule: string;
}

export interface Experiment {
  format: number;
  id: string;
  name: string;
  description?: string;
  /** Built-in templates cannot be edited, only copied. */
  builtIn?: boolean;
  /** For a copy: the id of the experiment it started from. */
  basedOn?: string;
  /** Which family it belongs to in the list. */
  family?: 'study' | 'chamber' | 'mine';

  /** raw: plain text. chat: the model's chat format. */
  textFormat: 'raw' | 'chat';
  seed: number;
  /** Most model calls one run may make. */
  budget?: number;
  /** Dials that must exist on the model. */
  requires?: string[];

  /** Named values every expression can read. "builtin:<name>" loads a bundled dataset. */
  data?: Record<string, Value>;
  inputs?: Input[];

  /** Once per run. Its variables, dials and rows are kept. */
  setup?: Step[];
  phases: Phase[];
  /** Named step lists, run with Run block. */
  blocks?: Record<string, Step[]>;

  analysis?: AnalysisBlock[];
  hypotheses?: Hypothesis[];
  /** A summary the app writes for a built-in experiment's own rows. */
  summary?: string;
}

/** Labels, groups and icons, for the editor and the guide. */
export type StepGroup =
  | 'Dials'
  | 'Conversation'
  | 'Model'
  | 'Measure'
  | 'Logic'
  | 'Code';

export const STEP_INFO: Record<
  StepType,
  {label: string; group: StepGroup; icon: string; summary: string}
> = {
  setDials: {
    label: 'Set dials',
    group: 'Dials',
    icon: 'tune-variant',
    summary: 'Turn dials on at a dose, or all off',
  },
  setLora: {
    label: 'Set LoRA',
    group: 'Dials',
    icon: 'layers-outline',
    summary: 'Switch adapters and their strength',
  },
  calibrate: {
    label: 'Calibrate',
    group: 'Dials',
    icon: 'stairs-up',
    summary: 'Find the dose where replies start to loop',
  },
  buildDial: {
    label: 'Build a dial',
    group: 'Dials',
    icon: 'hammer-wrench',
    summary: 'Make a dial from example sentences',
  },
  randomDial: {
    label: 'Random dial',
    group: 'Dials',
    icon: 'dice-multiple-outline',
    summary: 'A random direction as strong as another dial',
  },
  separateDial: {
    label: 'Separate dials',
    group: 'Dials',
    icon: 'set-split',
    summary: 'Remove other dials’ directions from one',
  },
  fresh: {
    label: 'Fresh start',
    group: 'Conversation',
    icon: 'restart',
    summary: 'Empty the conversation and the model’s memory',
  },
  message: {
    label: 'Add message',
    group: 'Conversation',
    icon: 'message-text-outline',
    summary: 'Add system, user or assistant text',
  },
  generate: {
    label: 'Generate',
    group: 'Model',
    icon: 'creation',
    summary: 'The model writes a reply',
  },
  choose: {
    label: 'Choose',
    group: 'Model',
    icon: 'gesture-tap-button',
    summary: 'Score one-token answers and pick one',
  },
  readDial: {
    label: 'Read dials',
    group: 'Measure',
    icon: 'gauge',
    summary: 'How strongly text lights up dials',
  },
  record: {
    label: 'Record',
    group: 'Measure',
    icon: 'table-row-plus-after',
    summary: 'Save a row of results',
  },
  compute: {
    label: 'Compute',
    group: 'Logic',
    icon: 'calculator-variant-outline',
    summary: 'Set variables from expressions',
  },
  if: {
    label: 'If',
    group: 'Logic',
    icon: 'call-split',
    summary: 'Run steps only when something is true',
  },
  repeat: {
    label: 'Repeat',
    group: 'Logic',
    icon: 'repeat',
    summary: 'Run steps several times',
  },
  forEach: {
    label: 'For each',
    group: 'Logic',
    icon: 'format-list-numbered',
    summary: 'Run steps once per item in a list',
  },
  call: {
    label: 'Run block',
    group: 'Logic',
    icon: 'arrow-right-bold-box-outline',
    summary: 'Run a named list of steps',
  },
  fail: {
    label: 'Stop if',
    group: 'Logic',
    icon: 'alert-octagon-outline',
    summary: 'Stop the run with a message',
  },
  code: {
    label: 'Code',
    group: 'Code',
    icon: 'code-braces',
    summary: 'Your own JavaScript, in a sandbox',
  },
};

export const STEP_GROUPS: StepGroup[] = [
  'Dials',
  'Conversation',
  'Model',
  'Measure',
  'Logic',
  'Code',
];

/** Steps that hold other steps, by field. */
export const childLists = (
  s: Step,
): Array<['then' | 'else' | 'steps', Step[]]> =>
  s.type === 'if'
    ? [
        ['then', s.then],
        ['else', s.else ?? []],
      ]
    : s.type === 'repeat' || s.type === 'forEach'
      ? [['steps', s.steps]]
      : [];
