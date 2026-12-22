/**
 * Runs an experiment file, step by step, on the steering engine.
 *
 * The runner knows nothing about the phone: the host hands it an Engine (the model),
 * a ResultsFile (where rows go) and the dials the model has. The same code runs on the
 * phone, in the PC test rig, and without a model as a dry run.
 */
import type {BuiltDial} from '../steering/builder';
import {
  BUILT_INS,
  expr,
  fill,
  Functions,
  isTruthy,
  loopScore,
  Scope,
  Value,
} from './expr';
import type {
  ChooseStep,
  DialMode,
  Experiment,
  GenerateStep,
  Phase,
  Sampling,
  Step,
} from './types';
import {STEP_INFO} from './types';

export interface Message {
  role: string;
  content: string;
}

/** What the runner needs from the model. */
export interface Engine {
  steering<T = any>(
    op: string,
    params?: object,
    onProgress?: (done: number, total: number) => void,
  ): Promise<T>;
  completion(params: Record<string, unknown>): Promise<{text: string}>;
  clearCache(): Promise<void>;
  /** The model's chat format, with the reply's start added. */
  formatChat(messages: Message[]): Promise<string>;
  /** Adapters by name; an empty list removes them all. */
  setLoras?(loras: Array<{name: string; scale: number}>): Promise<void>;
}

/** Runs a Code step. The phone's version lives in an isolated process. */
export interface Sandbox {
  run(
    source: string,
    vars: Record<string, Value>,
    api: SandboxApi,
    limits: {timeMs: number; memoryMb: number},
  ): Promise<Record<string, Value>>;
}

/** The only things code in the sandbox can ask the app to do. */
export interface SandboxApi {
  generate(args: Value): Promise<Value>;
  choose(args: Value): Promise<Value>;
  setDials(args: Value): Promise<Value>;
  setLoras(args: Value): Promise<Value>;
  readDials(args: Value): Promise<Value>;
  random(stream?: Value): Promise<Value>;
  record(row: Value): Promise<Value>;
  log(text: Value): Promise<Value>;
}

/** Where results go: one JSON object per line. */
export interface ResultsFile {
  read(): Promise<string>;
  append(line: string): Promise<void>;
}

export interface Progress {
  stage: string;
  done: number;
  total: number;
  calls: number;
}

/** What a dry run shows: the exact text each model call would get. */
export interface TraceEvent {
  where: string;
  kind: 'generate' | 'choose' | 'read' | 'dials' | 'lora' | 'record' | 'code';
  text: string;
}

export interface RunOptions {
  experiment: Experiment;
  inputs?: Record<string, Value>;
  engine: Engine;
  /** The model's own dials. */
  dials: BuiltDial[];
  /** Folder for dials the experiment builds. */
  dialDir: string;
  results: ResultsFile;
  /** Bundled datasets, for data entries written "builtin:<name>". */
  datasets?: Record<string, Value>;
  sandbox?: Sandbox;
  onProgress?: (p: Progress) => void;
  shouldStop?: () => boolean;
  /** For a dry run: every model call is reported here. */
  onTrace?: (e: TraceEvent) => void;
  /** A dry run keeps traces of only this many trials per phase. Default all. */
  traceTrials?: number;
  /** For a dry run without a model: any dial named exists. */
  placeholderDials?: boolean;
}

export class RunError extends Error {
  constructor(
    message: string,
    readonly where = '',
  ) {
    super(where ? `${where}: ${message}` : message);
  }
}

class Stopped extends Error {}

// ---------------------------------------------------------------------------
// Results file
// ---------------------------------------------------------------------------

export type Row = Record<string, Value>;

export type Line =
  | {
      k: 'start';
      fingerprint: string;
      experiment: Experiment;
      inputs: Record<string, Value>;
      at: string;
    }
  | {k: 'setup'; run: Record<string, Value>; dials: BuiltDial[]; rows: Row[]}
  | {
      k: 'trial';
      phase: string;
      key: string;
      cell: string;
      rows: Row[];
      run: Record<string, Value>;
    };

export function parseResults(text: string) {
  const lines: Line[] = [];
  for (const l of text.split('\n')) {
    if (l.trim()) {
      try {
        lines.push(JSON.parse(l));
      } catch {
        // a line cut short when the phone stopped: the trial runs again
      }
    }
  }
  const start = lines.find(l => l.k === 'start') as
    | Extract<Line, {k: 'start'}>
    | undefined;
  const setup = lines.find(l => l.k === 'setup') as
    | Extract<Line, {k: 'setup'}>
    | undefined;
  const trials = lines.filter(l => l.k === 'trial') as Array<
    Extract<Line, {k: 'trial'}>
  >;
  const rows: Row[] = [...(setup?.rows ?? []), ...trials.flatMap(t => t.rows)];
  return {start, setup, trials, rows};
}

/** A short fingerprint of the experiment and its settings (FNV-1a, 64-bit). */
export function fingerprint(value: unknown): string {
  const text = JSON.stringify(value);
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ c, 0x0100019d) >>> 0;
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}

/** What makes two runs the same run: the steps and the settings, not the name. */
export const runIdentity = (exp: Experiment, inputs: Record<string, Value>) =>
  fingerprint({
    ...exp,
    name: undefined,
    description: undefined,
    builtIn: undefined,
    basedOn: undefined,
    family: undefined,
    inputs: undefined,
    values: inputs,
  });

// ---------------------------------------------------------------------------
// Random numbers
// ---------------------------------------------------------------------------

/** Seeded generator (mulberry32). */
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

/** Greedy decoding with every sampler trick off. */
const greedy = (seed: number) => ({
  temperature: 0,
  top_k: 1,
  top_p: 1,
  min_p: 0,
  penalty_repeat: 1,
  penalty_freq: 0,
  penalty_present: 0,
  mirostat: 0,
  seed,
});

const isList = (v: Value): v is Value[] => Array.isArray(v);
const isObj = (v: Value): v is {[k: string]: Value} =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const RESERVED = new Set([
  'run',
  'dials',
  'layers',
  'true',
  'false',
  'null',
  'and',
  'or',
  'not',
]);

// ---------------------------------------------------------------------------
// The runner
// ---------------------------------------------------------------------------

interface Trial {
  scope: Scope;
  conversation: Message[];
  rows: Row[];
  runChanges: Record<string, Value>;
  /** Where in the experiment we are, for error messages. */
  path: string[];
  trace: boolean;
}

export class Runner {
  private exp: Experiment;
  private engine: Engine;
  private dials = new Map<string, BuiltDial>();
  private built: BuiltDial[] = [];
  private run: Record<string, Value> = {};
  private data: Record<string, Value> = {};
  private inputs: Record<string, Value>;
  private streams = new Map<string, () => number>();
  private nLayers = 0;
  calls = 0;
  private fns: Functions;
  private progress: Progress = {stage: '', done: 0, total: 0, calls: 0};

  constructor(private o: RunOptions) {
    this.exp = o.experiment;
    this.engine = o.engine;
    this.inputs = {};
    for (const input of this.exp.inputs ?? []) {
      this.inputs[input.name] = o.inputs?.[input.name] ?? input.value;
    }
    for (const d of o.dials) {
      this.dials.set(d.id, d);
    }
    for (const [k, v] of Object.entries(this.exp.data ?? {})) {
      if (typeof v === 'string' && v.startsWith('builtin:')) {
        const name = v.slice('builtin:'.length);
        if (!o.datasets || !(name in o.datasets)) {
          throw new RunError(
            `There is no bundled dataset "${name}"`,
            `Data › ${k}`,
          );
        }
        this.data[k] = o.datasets[name];
      } else {
        this.data[k] = v;
      }
    }
    this.reseed('main', this.exp.seed);
    this.fns = {
      ...BUILT_INS,
      random: (stream = 'main') => this.stream(String(stream))(),
      randint: (lo, hi, stream = 'main') =>
        (lo as number) +
        Math.floor(
          this.stream(String(stream))() * ((hi as number) - (lo as number) + 1),
        ),
      reseed: (stream, seed) => {
        this.reseed(String(stream), seed as number);
        return null;
      },
      shuffle: (xs, stream = 'main') => {
        if (!isList(xs)) {
          return [];
        }
        const r = this.stream(String(stream));
        const out = [...xs];
        for (let i = out.length - 1; i > 0; i--) {
          const j = Math.floor(r() * (i + 1));
          [out[i], out[j]] = [out[j], out[i]];
        }
        return out;
      },
      dialsIn: group =>
        [...this.dials.values()].filter(d => d.group === group).map(d => d.id),
      hasDial: id => this.dials.has(String(id)),
    };
  }

  private reseed(stream: string, seed: number) {
    this.streams.set(stream, seededRandom(seed));
  }

  private stream(name: string) {
    let s = this.streams.get(name);
    if (!s) {
      // A new stream starts from the experiment's seed mixed with its name.
      s = seededRandom(
        (this.exp.seed ^ parseInt(fingerprint(name).slice(0, 8), 16)) >>> 0,
      );
      this.streams.set(name, s);
    }
    return s;
  }

  private dialInfo(): Value {
    const out: Record<string, Value> = {};
    for (const d of this.dials.values()) {
      out[d.id] = {
        id: d.id,
        group: d.group,
        layer: d.layer,
        extractLayer: d.extractLayer,
        norm: d.norm,
        ratio: d.ratio,
        center: d.center,
        quality: d.quality ?? null,
      };
    }
    return out;
  }

  private baseScope(): Scope {
    return {
      ...this.data,
      ...this.inputs,
      run: this.run,
      dials: this.dialInfo(),
      layers: this.nLayers,
    };
  }

  // --- small helpers -------------------------------------------------------

  private where(t: Trial) {
    return t.path.join(' › ');
  }

  private ev(t: Trial, source: string, what: string): Value {
    try {
      return expr(source).evaluate(t.scope, this.fns);
    } catch (e) {
      throw new RunError(`${what}: ${(e as Error).message}`, this.where(t));
    }
  }

  private num(t: Trial, source: string, what: string): number {
    const v = this.ev(t, source, what);
    if (typeof v !== 'number' || Number.isNaN(v)) {
      throw new RunError(
        `${what} should be a number, not ${JSON.stringify(v)}`,
        this.where(t),
      );
    }
    return v;
  }

  private text(t: Trial, template: string, what: string): string {
    try {
      return fill(template, t.scope, this.fns);
    } catch (e) {
      throw new RunError(`${what}: ${(e as Error).message}`, this.where(t));
    }
  }

  private list(t: Trial, source: string, what: string): Value[] {
    const v = this.ev(t, source, what);
    if (!isList(v)) {
      throw new RunError(`${what} should be a list`, this.where(t));
    }
    return v;
  }

  private assign(t: Trial, name: string, value: Value) {
    if (name.startsWith('run.')) {
      const key = name.slice(4);
      if (!NAME.test(key)) {
        throw new RunError(`"${name}" is not a usable name`, this.where(t));
      }
      this.run[key] = value;
      t.runChanges[key] = value;
      return;
    }
    if (!NAME.test(name) || RESERVED.has(name)) {
      throw new RunError(
        `"${name}" is not a usable variable name`,
        this.where(t),
      );
    }
    t.scope[name] = value;
  }

  private dial(t: Trial, id: string): BuiltDial {
    let d = this.dials.get(id);
    if (!d && this.o.placeholderDials && NAME.test(id)) {
      d = {
        id,
        group: 'custom',
        path: `(${id})`,
        extractLayer: 14,
        layer: 14,
        norm: 1,
        ratio: 0.25,
        center: 0,
      };
      this.dials.set(id, d);
    }
    if (!d) {
      throw new RunError(
        `The dial "${id}" is not on this model. Build it on the Dials screen, or add a Build a dial step before this one.`,
        this.where(t),
      );
    }
    return d;
  }

  private checkStop() {
    if (this.o.shouldStop?.()) {
      throw new Stopped();
    }
  }

  private countCall(t: Trial) {
    this.checkStop();
    this.calls++;
    this.progress.calls = this.calls;
    if (this.exp.budget && this.calls > this.exp.budget) {
      throw new RunError(
        `This run reached its budget of ${this.exp.budget} model calls. Raise the budget in the experiment's settings to go on; finished trials are kept.`,
        this.where(t),
      );
    }
  }

  private trace(t: Trial, kind: TraceEvent['kind'], text: string) {
    if (t.trace) {
      this.o.onTrace?.({where: this.where(t), kind, text});
    }
  }

  private sampling(t: Trial, s: Sampling | undefined) {
    const seed =
      s?.seed !== undefined ? this.num(t, s.seed, 'Seed') : this.exp.seed;
    if (!s || !s.temperature) {
      return {
        ...greedy(seed),
        ...(s?.penalty_repeat !== undefined && {
          penalty_repeat: s.penalty_repeat,
        }),
      };
    }
    return {
      temperature: s.temperature,
      top_k: s.top_k ?? 40,
      top_p: s.top_p ?? 1,
      min_p: s.min_p ?? 0,
      penalty_repeat: s.penalty_repeat ?? 1,
      penalty_freq: 0,
      penalty_present: 0,
      mirostat: 0,
      seed,
    };
  }

  private rawConversation(t: Trial) {
    return t.conversation.map(m => m.content).join('');
  }

  private showConversation(t: Trial) {
    return t.conversation.map(m => `[${m.role}] ${m.content}`).join('\n');
  }

  private defaultMode(d: BuiltDial): DialMode {
    return d.group === 'chamber' ? 'add_last' : 'add';
  }

  // --- steps ---------------------------------------------------------------

  private async steps(t: Trial, steps: Step[], label: string) {
    for (const [i, step] of steps.entries()) {
      t.path.push(
        `${label} step ${i + 1} (${STEP_INFO[step.type]?.label ?? step.type})`,
      );
      await this.step(t, step);
      t.path.pop();
    }
  }

  private async step(t: Trial, s: Step): Promise<void> {
    switch (s.type) {
      case 'setDials': {
        const entries: Array<{
          id: string;
          path: string;
          layer: number;
          coeff: number;
          mode: DialMode;
          center: number;
        }> = [];
        for (const e of s.dials) {
          const dose = this.num(t, e.dose, 'Dose');
          if (
            dose === 0 &&
            (!e.mode || e.mode === 'add' || e.mode === 'add_last')
          ) {
            continue; // off: the dial need not even exist
          }
          const d = this.dial(t, this.text(t, e.dial, 'Dial'));
          const mode = e.mode ?? this.defaultMode(d);
          entries.push({
            id: d.id,
            path: d.path,
            layer: d.layer,
            coeff: dose,
            mode,
            center: d.center,
          });
        }
        const timing = s.timing ?? 'whole';
        this.trace(
          t,
          'dials',
          entries.length
            ? entries.map(e => `${e.id} ${e.mode} ${e.coeff}`).join(', ') +
                ` (${timing})`
            : 'all off',
        );
        await this.engine.steering('set', {timing, dials: entries});
        return;
      }
      case 'setLora': {
        const loras = s.loras.map(l => ({
          name: this.text(t, l.name, 'Adapter'),
          scale: this.num(t, l.scale, 'Strength'),
        }));
        if (!this.engine.setLoras) {
          throw new RunError(
            'This engine cannot switch adapters',
            this.where(t),
          );
        }
        this.trace(
          t,
          'lora',
          loras.length
            ? loras.map(l => `${l.name} ${l.scale}`).join(', ')
            : 'none',
        );
        await this.engine.setLoras(loras.filter(l => l.scale !== 0));
        return;
      }
      case 'fresh':
        await this.engine.clearCache();
        if (s.conversation !== false) {
          t.conversation = [];
        }
        return;
      case 'message':
        t.conversation.push({
          role: s.role,
          content: this.text(t, s.text, 'Message'),
        });
        return;
      case 'generate':
        return this.generate(t, s);
      case 'choose':
        return this.choose(t, s);
      case 'readDial': {
        const ids = this.ev(t, s.dials, 'Dials');
        const list = (isList(ids) ? ids : [ids]).map(String);
        const dials = list.map(id => this.dial(t, id));
        let text: string;
        let formatted = false;
        if (s.messages) {
          const msgs = this.list(
            t,
            s.messages,
            'Messages',
          ) as unknown as Message[];
          text = await this.engine.formatChat(msgs);
          formatted = true;
        } else if (s.text) {
          text = this.text(t, s.text, 'Text');
        } else if (this.exp.textFormat === 'chat') {
          text = await this.engine.formatChat(t.conversation);
          formatted = true;
        } else {
          text = this.rawConversation(t);
        }
        this.countCall(t);
        this.trace(t, 'read', text);
        const name = '_read';
        const out: Record<string, Value> = {};
        try {
          await this.engine.steering('capture', {
            name,
            prompts: [text],
            layers: [...new Set(dials.map(d => d.extractLayer))],
            formatted,
          });
          for (const d of dials) {
            const r = await this.engine.steering<{values: number[]}>(
              'project',
              {
                name,
                path: d.path,
                layer: d.extractLayer,
                values: true,
              },
            );
            out[d.id] = r.values?.[0] ?? 0;
          }
        } finally {
          await this.engine.steering('drop', {name}).catch(() => undefined);
        }
        this.assign(t, s.save, out);
        return;
      }
      case 'compute':
        for (const [name, source] of s.set) {
          this.assign(t, name, this.ev(t, source, name));
        }
        return;
      case 'if':
        if (isTruthy(this.ev(t, s.when, 'Condition'))) {
          await this.steps(t, s.then, 'then');
        } else if (s.else) {
          await this.steps(t, s.else, 'else');
        }
        return;
      case 'repeat': {
        const n = this.num(t, s.times, 'Times');
        if (n > 1e6) {
          throw new RunError(
            'Repeat is limited to a million passes',
            this.where(t),
          );
        }
        for (let i = 0; i < n; i++) {
          if (s.counter) {
            this.assign(t, s.counter, i);
          }
          await this.steps(t, s.steps, `pass ${i + 1}`);
          if (s.until && isTruthy(this.ev(t, s.until, 'Until'))) {
            break;
          }
        }
        return;
      }
      case 'forEach': {
        const items = this.list(t, s.in, 'List');
        for (const [i, item] of items.entries()) {
          this.assign(t, s.as, item);
          if (s.index) {
            this.assign(t, s.index, i);
          }
          await this.steps(t, s.steps, `item ${i + 1}`);
        }
        return;
      }
      case 'call': {
        const block = this.exp.blocks?.[s.block];
        if (!block) {
          throw new RunError(`There is no block "${s.block}"`, this.where(t));
        }
        if (t.path.filter(p => p.startsWith(`block ${s.block}`)).length > 20) {
          throw new RunError(
            `Block "${s.block}" runs itself too deeply`,
            this.where(t),
          );
        }
        await this.steps(t, block, `block ${s.block}`);
        return;
      }
      case 'calibrate':
        return this.calibrate(t, s);
      case 'record': {
        const row: Row = {};
        for (const [name, source] of s.fields) {
          row[name] = this.ev(t, source, name);
        }
        if (s.spread) {
          const extra = this.ev(t, s.spread, 'Spread');
          if (isObj(extra)) {
            Object.assign(row, extra);
          }
        }
        for (const [name, source] of s.after ?? []) {
          row[name] = this.ev(t, source, name);
        }
        t.rows.push(row);
        this.trace(t, 'record', JSON.stringify(row));
        return;
      }
      case 'fail':
        if (isTruthy(this.ev(t, s.when, 'Condition'))) {
          throw new RunError(this.text(t, s.message, 'Message'), this.where(t));
        }
        return;
      case 'buildDial':
        return this.buildDial(t, s);
      case 'randomDial': {
        const like = this.dial(t, this.text(t, s.like, 'Like'));
        const seed = this.num(t, s.seed, 'Seed');
        const id = this.newId(t, s.id);
        const path = `${this.o.dialDir}/${id}.gguf`;
        await this.engine.steering('build', {
          random_norm: like.norm,
          seed,
          layer: like.layer,
          path,
          meta: {id, experiment: this.exp.id},
        });
        this.addDial({
          ...like,
          id,
          group: 'custom',
          path,
          center: 0,
          quality: undefined,
        });
        return;
      }
      case 'separateDial': {
        const from = this.dial(t, this.text(t, s.from, 'From'));
        const against = s.against.map(a =>
          this.dial(t, this.text(t, a, 'Against')),
        );
        const id = this.newId(t, s.id);
        const path = `${this.o.dialDir}/${id}.gguf`;
        await this.engine.steering('orthogonalize', {
          path: from.path,
          against: against.map(d => d.path),
          out: path,
          layer: from.layer,
          meta: {id, experiment: this.exp.id},
        });
        this.addDial({...from, id, path});
        return;
      }
      case 'code':
        return this.code(t, s);
    }
  }

  private newId(t: Trial, template: string) {
    const id = this.text(t, template, 'Dial id');
    if (!NAME.test(id)) {
      throw new RunError(
        `"${id}" is not a usable dial id: letters, digits and _ only`,
        this.where(t),
      );
    }
    return id;
  }

  private addDial(d: BuiltDial) {
    this.dials.set(d.id, d);
    this.built = [...this.built.filter(b => b.id !== d.id), d];
  }

  private async promptFor(t: Trial, s: GenerateStep | ChooseStep) {
    if (s.prompt !== undefined) {
      return {prompt: this.text(t, s.prompt, 'Prompt'), formatted: false};
    }
    if (this.exp.textFormat === 'chat') {
      return {messages: t.conversation, formatted: true};
    }
    return {prompt: this.rawConversation(t), formatted: false};
  }

  private async generate(t: Trial, s: GenerateStep) {
    const p = await this.promptFor(t, s);
    const n = this.num(t, s.maxTokens, 'Length');
    const sampling = this.sampling(t, s.sampling);
    this.countCall(t);
    this.trace(t, 'generate', p.prompt ?? this.showConversation(t));
    if (s.fresh !== false) {
      await this.engine.clearCache();
    }
    const r = await this.engine.completion({
      ...(p.prompt !== undefined
        ? {prompt: p.prompt}
        : {messages: p.messages, jinja: true, enable_thinking: false}),
      n_predict: n,
      ...(s.stop?.length && {stop: s.stop}),
      ...sampling,
    });
    this.checkStop();
    this.assign(t, s.save, r.text);
    if (s.append ?? s.prompt === undefined) {
      t.conversation.push({role: 'assistant', content: r.text});
    }
  }

  private async choose(t: Trial, s: ChooseStep) {
    const p = await this.promptFor(t, s);
    const prompt =
      p.prompt !== undefined
        ? p.prompt
        : await this.engine.formatChat(t.conversation);
    const answers = s.answers.map(a => this.text(t, a, 'Answer'));
    this.countCall(t);
    this.trace(t, 'choose', `${prompt}\n→ ${answers.join(' / ')}`);
    const r = await this.engine.steering<{
      logits: Record<string, number>;
      top: string;
    }>('logits', {
      prompt,
      labels: answers,
      first_token: !!s.firstToken,
      formatted: p.formatted,
    });
    const scores = answers.map(a => r.logits[a]);
    const temp = s.temperature ?? 1;
    // p_i = 1 / sum_j exp((s_j - s_i) / T): for two answers, exactly the logistic of
    // their difference, as the built-in tests compute it.
    const clamp = (x: number) => Math.max(-40, Math.min(40, x));
    const probs = scores.map(
      (si, i) =>
        1 /
        scores.reduce(
          (acc, sj, j) =>
            acc + (i === j ? 1 : Math.exp(clamp((sj - si) / temp))),
          0,
        ),
    );
    let index = 0;
    if (s.pick === 'sample') {
      const eps = s.explore ?? 0;
      const mixed = probs.map(q => (1 - eps) * q + eps * (1 / answers.length));
      if (answers.length === 2) {
        // as the built-in tests: (1 - eps) * p + eps * 0.5
        mixed[0] = (1 - eps) * probs[0] + eps * 0.5;
      }
      const x = this.stream(s.stream ?? 'main')();
      let acc = 0;
      index = answers.length - 1;
      for (let i = 0; i < answers.length; i++) {
        acc += mixed[i];
        if (x < acc) {
          index = i;
          break;
        }
      }
    } else {
      for (let i = 1; i < scores.length; i++) {
        if (scores[i] > scores[index]) {
          index = i;
        }
      }
    }
    const result = {
      answer: answers[index],
      index,
      scores: Object.fromEntries(answers.map((a, i) => [a, scores[i]])),
      probs: Object.fromEntries(answers.map((a, i) => [a, probs[i]])),
      top: r.top ?? '',
    };
    this.assign(t, s.save, result);
    if (s.append) {
      t.conversation.push({role: 'assistant', content: answers[index]});
    }
  }

  private async calibrate(t: Trial, s: Extract<Step, {type: 'calibrate'}>) {
    const id = this.text(t, s.dial, 'Dial');
    const d = this.dial(t, id);
    const doses = this.list(t, s.doses, 'Doses') as number[];
    const prompts = this.list(t, s.prompts, 'Prompts').map(String);
    const n = this.num(t, s.maxTokens, 'Length');
    const threshold = this.num(t, s.threshold, 'Limit');
    const fraction = this.num(t, s.fraction, 'Fraction');
    const mode = s.mode ?? this.defaultMode(d);
    let calibrated: number | null = null;
    for (const dose of doses) {
      await this.engine.steering('set', {
        timing: 'whole',
        dials: dose
          ? [
              {
                id: d.id,
                path: d.path,
                layer: d.layer,
                coeff: dose,
                mode,
                center: d.center,
              },
            ]
          : [],
      });
      const reps: number[] = [];
      let sample = '';
      for (const p of prompts) {
        this.countCall(t);
        this.trace(t, 'generate', `${p}  (${d.id} at ${dose})`);
        await this.engine.clearCache();
        const r = await this.engine.completion({
          prompt: p,
          n_predict: n,
          ...greedy(this.exp.seed),
        });
        const text = r.text.trim();
        sample ||= text;
        reps.push(loopScore(text));
      }
      const rep = reps.reduce((a, b) => a + b, 0) / Math.max(1, reps.length);
      if (s.record !== false) {
        t.rows.push({
          stage: 'calibration',
          cell: id,
          key: `${dose}`,
          dose,
          mean_rep: Number(rep.toFixed(4)),
          coherent: rep < threshold ? 1 : 0,
          sample: sample.slice(0, 180),
        });
      }
      if (rep < threshold) {
        calibrated = dose;
      } else {
        break; // the coherence cliff: stop climbing
      }
    }
    await this.engine.steering('set', {dials: []});
    this.assign(
      t,
      s.save,
      Math.round(fraction * (calibrated ?? doses[0]) * 100) / 100,
    );
  }

  private async layerCount() {
    if (!this.nLayers) {
      const r = await this.engine.steering<{n_layer: number}>('capture', {
        name: '_size',
        prompts: ['Hello.'],
        layers: [1],
        bos: 'tokenizer',
      });
      await this.engine
        .steering('drop', {name: '_size'})
        .catch(() => undefined);
      this.nLayers = r.n_layer;
    }
    return this.nLayers;
  }

  private async buildDial(t: Trial, s: Extract<Step, {type: 'buildDial'}>) {
    const id = this.newId(t, s.id);
    t.scope.layers = await this.layerCount();
    const positive = this.list(t, s.positive, 'Examples').map(String);
    const baseline = this.list(t, s.baseline, 'Baseline').map(String);
    const layer = Math.round(this.num(t, s.layer, 'Layer'));
    if (layer < 1 || layer >= this.nLayers) {
      throw new RunError(
        `Layer ${layer} is outside 1 to ${this.nLayers - 1}`,
        this.where(t),
      );
    }
    const bos = s.bos ?? 'tokenizer';
    const pos = `_b_${id}_pos`;
    const base = `_b_${id}_base`;
    const path = `${this.o.dialDir}/${id}.gguf`;
    this.countCall(t);
    try {
      await this.engine.steering('capture', {
        name: pos,
        prompts: positive,
        layers: [layer],
        bos,
      });
      await this.engine.steering('capture', {
        name: base,
        prompts: baseline,
        layers: [layer],
        bos,
      });
      let unit: number | undefined;
      if (s.scale === 'quarter') {
        const norms = await this.engine.steering<Record<string, number>>(
          'norms',
          {name: base},
        );
        unit = norms[String(layer)] / 4;
      }
      const r = await this.engine.steering<{norm: number}>('build', {
        positive: [{name: pos}],
        baseline: [{name: base}],
        variance: s.denoise ?? 0,
        ...(unit !== undefined && {norm_target: unit}),
        layer,
        path,
        meta: {id, experiment: this.exp.id},
      });
      const {center} = await this.engine.steering<{center: number}>('project', {
        path,
        layer,
        name: base,
      });
      this.addDial({
        id,
        group: 'custom',
        path,
        extractLayer: layer,
        layer,
        norm: unit ?? r.norm,
        ratio: unit !== undefined ? 0.25 : 0,
        center,
      });
    } finally {
      await this.engine.steering('drop', {name: pos}).catch(() => undefined);
      await this.engine.steering('drop', {name: base}).catch(() => undefined);
    }
  }

  private async code(t: Trial, s: Extract<Step, {type: 'code'}>) {
    if (!this.o.sandbox) {
      throw new RunError(
        'Code steps need the sandbox, which this build does not have',
        this.where(t),
      );
    }
    const vars: Record<string, Value> = {};
    for (const [k, v] of Object.entries(t.scope)) {
      if (k !== 'dials') {
        vars[k] = v;
      }
    }
    vars.dials = this.dialInfo();
    this.trace(t, 'code', s.source);
    const api = this.sandboxApi(t);
    let out: Record<string, Value>;
    try {
      out = await this.o.sandbox.run(s.source, vars, api, {
        timeMs: (s.timeLimit ?? 10) * 1000,
        memoryMb: s.memoryLimit ?? 64,
      });
    } catch (e) {
      if (e instanceof Stopped || e instanceof RunError) {
        throw e;
      }
      // A stop pressed while the code ran ends the code too.
      this.checkStop();
      throw new RunError(
        `The code stopped: ${(e as Error).message}`,
        this.where(t),
      );
    }
    for (const [k, v] of Object.entries(out)) {
      if (k === 'dials' || k === 'layers') {
        continue;
      }
      if (k === 'run' && isObj(v)) {
        for (const [rk, rv] of Object.entries(v)) {
          if (JSON.stringify(this.run[rk]) !== JSON.stringify(rv)) {
            this.assign(t, `run.${rk}`, rv);
          }
        }
        continue;
      }
      if (NAME.test(k) && !RESERVED.has(k)) {
        t.scope[k] = v;
      }
    }
  }

  /**
   * What code may ask for: the same powers as the steps, run through the same step
   * code, so a request from code is checked exactly as the matching step would be.
   * Values from code are handed over as variables, never as expressions.
   */
  private sandboxApi(t: Trial): SandboxApi {
    let n = 0;
    const v = (value: Value) => {
      const name = `_code${n++}`;
      t.scope[name] = value ?? null;
      return name;
    };
    const tpl = (value: Value) =>
      `{{${v(typeof value === 'string' ? value : JSON.stringify(value))}}}`;
    const arg = (a: Value): Record<string, Value> => (isObj(a) ? a : {});
    const take = (name: string) => {
      const out = t.scope[name] ?? null;
      for (const k of Object.keys(t.scope)) {
        if (k.startsWith('_code')) {
          delete t.scope[k];
        }
      }
      n = 0;
      return out;
    };
    return {
      generate: async a => {
        const o = arg(a);
        const s = isObj(o.sampling) ? o.sampling : undefined;
        await this.generate(t, {
          type: 'generate',
          save: '_code_out',
          maxTokens: v(o.maxTokens ?? 64),
          ...(o.prompt !== undefined &&
            o.prompt !== null && {prompt: tpl(o.prompt)}),
          ...(s && {
            sampling: {
              temperature:
                typeof s.temperature === 'number' ? s.temperature : undefined,
              top_k: typeof s.top_k === 'number' ? s.top_k : undefined,
              top_p: typeof s.top_p === 'number' ? s.top_p : undefined,
              min_p: typeof s.min_p === 'number' ? s.min_p : undefined,
              penalty_repeat:
                typeof s.penalty_repeat === 'number'
                  ? s.penalty_repeat
                  : undefined,
              ...(s.seed !== undefined && {seed: v(s.seed)}),
            },
          }),
          fresh: o.fresh !== false,
          ...(o.append !== undefined && {append: !!o.append}),
        });
        return take('_code_out');
      },
      choose: async a => {
        const o = arg(a);
        await this.choose(t, {
          type: 'choose',
          save: '_code_out',
          answers: (isList(o.answers) ? o.answers : []).map(tpl),
          ...(o.prompt !== undefined &&
            o.prompt !== null && {prompt: tpl(o.prompt)}),
          firstToken: !!o.firstToken,
          pick: o.pick === 'sample' ? 'sample' : 'best',
          ...(typeof o.temperature === 'number' && {
            temperature: o.temperature,
          }),
          ...(typeof o.explore === 'number' && {explore: o.explore}),
          ...(typeof o.stream === 'string' && {stream: o.stream}),
        });
        return take('_code_out');
      },
      setDials: async a => {
        const o = isList(a) ? {dials: a} : arg(a);
        await this.step(t, {
          type: 'setDials',
          timing: o.timing === 'new' ? 'new' : 'whole',
          dials: (isList(o.dials) ? o.dials : []).map(x => {
            const d = arg(x);
            return {
              dial: tpl(d.dial ?? ''),
              dose: v(d.dose ?? 0),
              ...(['add', 'add_last', 'clamp', 'remove'].includes(
                String(d.mode),
              ) && {mode: d.mode as DialMode}),
            };
          }),
        });
        take('');
        return null;
      },
      setLoras: async a => {
        await this.step(t, {
          type: 'setLora',
          loras: (isList(a) ? a : []).map(x => ({
            name: tpl(arg(x).name ?? ''),
            scale: v(arg(x).scale ?? 1),
          })),
        });
        take('');
        return null;
      },
      readDials: async a => {
        const o = arg(a);
        await this.step(t, {
          type: 'readDial',
          save: '_code_out',
          dials: v(o.dials ?? []),
          ...(o.text !== undefined && o.text !== null && {text: tpl(o.text)}),
          ...(isList(o.messages) && {messages: v(o.messages)}),
        });
        return take('_code_out');
      },
      random: async stream =>
        this.stream(typeof stream === 'string' ? stream : 'main')(),
      record: async row => {
        if (isObj(row)) {
          t.rows.push(row);
          this.trace(t, 'record', JSON.stringify(row));
        }
        return null;
      },
      log: async text => {
        this.trace(
          t,
          'code',
          `log: ${typeof text === 'string' ? text : JSON.stringify(text)}`,
        );
        return null;
      },
    };
  }

  // --- the run ---------------------------------------------------------------

  private newTrial(path: string[], scope: Scope, trace: boolean): Trial {
    return {scope, conversation: [], rows: [], runChanges: {}, path, trace};
  }

  /** Cells of a phase, in order: every combination of the factors. */
  private cells(phase: Phase, scope: Scope) {
    const t = this.newTrial([`${phase.name}`], scope, false);
    const factors = (phase.factors ?? []).map(f => ({
      name: f.name,
      values:
        typeof f.values === 'string'
          ? this.list(t, f.values, `Factor ${f.name}`)
          : f.values,
    }));
    let cells: Array<Record<string, Value>> = [{}];
    for (const f of factors) {
      cells = cells.flatMap(c =>
        f.values.map((v, i) => ({...c, [f.name]: v, [`${f.name}_index`]: i})),
      );
    }
    return cells.map(vars => {
      const name = phase.cellName
        ? String(
            this.ev(
              {...t, scope: {...scope, ...vars}},
              phase.cellName,
              'Cell name',
            ),
          )
        : factors
            .map(f => {
              const v = vars[f.name];
              return typeof v === 'string' ||
                typeof v === 'number' ||
                typeof v === 'boolean'
                ? String(v)
                : String(vars[`${f.name}_index`]);
            })
            .join(' · ') || phase.name;
      return {vars, name};
    });
  }

  /** Runs to the end, or until stopped. Resumes from whatever the results file holds. */
  async start(): Promise<{stopped: boolean; calls: number}> {
    const o = this.o;
    const id = runIdentity(this.exp, this.inputs);
    const prior = parseResults(await o.results.read());
    if (prior.start && prior.start.fingerprint !== id) {
      throw new RunError(
        'These results came from a different version of this experiment or other settings. Start over to run it as it is now.',
      );
    }
    if (!prior.start) {
      await o.results.append(
        JSON.stringify({
          k: 'start',
          fingerprint: id,
          experiment: this.exp,
          inputs: this.inputs,
          at: new Date().toISOString(),
        }),
      );
    }
    try {
      // Setup: once.
      if (prior.setup) {
        this.run = {...prior.setup.run};
        for (const d of prior.setup.dials) {
          this.addDial(d);
        }
      } else if (this.exp.setup?.length) {
        this.progress = {stage: 'Setup', done: 0, total: 1, calls: this.calls};
        o.onProgress?.(this.progress);
        const t = this.newTrial(['Setup'], this.baseScope(), true);
        await this.steps(t, this.exp.setup, 'Setup');
        await this.engine.steering('set', {dials: []});
        await o.results.append(
          JSON.stringify({
            k: 'setup',
            run: this.run,
            dials: this.built,
            rows: t.rows,
          }),
        );
      }
      for (const tr of prior.trials) {
        Object.assign(this.run, tr.run);
      }
      const done = new Set(prior.trials.map(tr => `${tr.phase}|${tr.key}`));

      for (const phase of this.exp.phases) {
        const cells = this.cells(phase, this.baseScope());
        const repeatsOf = (vars: Record<string, Value>) => {
          if (!phase.repeats) {
            return 1;
          }
          const t = this.newTrial(
            [phase.name],
            {...this.baseScope(), ...vars},
            false,
          );
          return Math.max(
            0,
            Math.floor(this.num(t, phase.repeats, 'Trials per cell')),
          );
        };
        const plan = cells.map(c => ({...c, repeats: repeatsOf(c.vars)}));
        const total = plan.reduce((n, c) => n + c.repeats, 0);
        let n = 0;
        let traced = 0;
        this.progress = {stage: phase.name, done: 0, total, calls: this.calls};
        o.onProgress?.(this.progress);
        for (const [ci, c] of plan.entries()) {
          for (let r = 0; r < c.repeats; r++) {
            const key = `${ci}|${r}`;
            if (done.has(`${phase.name}|${key}`)) {
              n++;
              continue;
            }
            this.checkStop();
            const trace = o.traceTrials === undefined || traced < o.traceTrials;
            traced++;
            const t = this.newTrial(
              [phase.name, c.name, `trial ${r + 1}`],
              {
                ...this.baseScope(),
                ...c.vars,
                cell: c.name,
                repeat: r,
                phase: phase.name,
              },
              trace,
            );
            await this.steps(t, phase.trial, 'trial');
            await o.results.append(
              JSON.stringify({
                k: 'trial',
                phase: phase.name,
                key,
                cell: c.name,
                rows: t.rows,
                run: t.runChanges,
              }),
            );
            this.progress = {
              stage: phase.name,
              done: ++n,
              total,
              calls: this.calls,
            };
            o.onProgress?.(this.progress);
          }
        }
      }
      return {stopped: false, calls: this.calls};
    } catch (e) {
      if (e instanceof Stopped) {
        return {stopped: true, calls: this.calls};
      }
      throw e;
    } finally {
      await this.engine.steering('set', {dials: []}).catch(() => undefined);
      await this.engine.clearCache().catch(() => undefined);
    }
  }
}

export const runExperiment = (o: RunOptions) => new Runner(o).start();

// ---------------------------------------------------------------------------
// Dry run
// ---------------------------------------------------------------------------

/** An engine with no model behind it: every reply is empty and every choice a tie. */
export function dryEngine(nLayers = 28): Engine {
  return {
    steering: (async (op: string, params: any = {}) => {
      switch (op) {
        case 'capture':
          return {n: params.prompts?.length ?? 0, n_layer: nLayers, n_embd: 0};
        case 'norms':
          return Object.fromEntries(
            (params.layers ?? Array.from({length: nLayers}, (_, i) => i)).map(
              (l: number) => [String(l), 4],
            ),
          );
        case 'build':
          return {
            norm: params.norm_target ?? params.random_norm ?? 1,
            layer: params.layer,
          };
        case 'project':
          return {center: 0, spread: 1, values: [0]};
        case 'logits':
          return {
            logits: Object.fromEntries(
              (params.labels ?? []).map((l: string) => [l, 0]),
            ),
            top: params.labels?.[0] ?? '',
          };
        default:
          return {};
      }
    }) as Engine['steering'],
    async completion() {
      return {text: ''};
    },
    async clearCache() {},
    async formatChat(messages) {
      return (
        messages.map(m => `<${m.role}>\n${m.content}\n`).join('') +
        '<assistant>\n'
      );
    },
    async setLoras() {},
  };
}

/** Walks an experiment without a model: counts its calls and shows the first trials' text. */
export async function dryRun(
  o: Omit<RunOptions, 'engine' | 'results' | 'onTrace'> & {
    nLayers?: number;
  },
) {
  const traces: TraceEvent[] = [];
  const lines: string[] = [];
  const runner = new Runner({
    ...o,
    engine: dryEngine(o.nLayers),
    results: {
      read: async () => '',
      append: async line => {
        lines.push(line);
      },
    },
    onTrace: e => traces.push(e),
    traceTrials: o.traceTrials ?? 2,
    placeholderDials: o.placeholderDials ?? true,
  });
  const r = await runner.start();
  const parsed = parseResults(lines.join('\n'));
  return {
    calls: r.calls,
    traces,
    rows: parsed.rows,
    trials: parsed.trials.length,
  };
}
