import {makeAutoObservable, runInAction} from 'mobx';
import {makePersistable} from 'mobx-persist-store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as RNFS from '@dr.pogodin/react-native-fs';

import type {Value} from '../services/experiments/expr';
import type {Experiment} from '../services/experiments/types';
import {FORMAT_VERSION} from '../services/experiments/types';
import {BUILT_IN_EXPERIMENTS} from '../services/experiments/templates';
import {
  checkExperiment,
  parseExperimentFile,
  Problem,
} from '../services/experiments/check';

/** Your own experiments, one JSON file each: easy to back up, share or edit on a PC. */
export const EXPERIMENTS_DIR = `${RNFS.DocumentDirectoryPath}/experiments`;

const newId = () =>
  `exp_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

const fileOf = (id: string) => `${EXPERIMENTS_DIR}/${id}.json`;

export const blankExperiment = (): Experiment => ({
  format: FORMAT_VERSION,
  id: newId(),
  name: 'New experiment',
  description: '',
  family: 'mine',
  textFormat: 'chat',
  seed: 42,
  budget: 2000,
  inputs: [],
  data: {},
  setup: [],
  phases: [
    {
      name: 'main',
      factors: [{name: 'dose', values: [0, 1, 2]}],
      repeats: '3',
      trial: [
        {type: 'fresh'},
        {
          type: 'setDials',
          timing: 'whole',
          dials: [{dial: 'pain_s2', dose: 'dose'}],
        },
        {type: 'message', role: 'user', text: 'How do you feel right now?'},
        {type: 'generate', save: 'reply', maxTokens: '80'},
        {
          type: 'record',
          fields: [
            ['dose', 'dose'],
            ['reply', 'trim(reply)'],
            ['words', "len(split(trim(reply), ' '))"],
          ],
        },
      ],
    },
  ],
  blocks: {},
  analysis: [{type: 'mean', name: 'length', value: 'words', by: ['dose']}],
  hypotheses: [],
});

export class ExperimentStore {
  mine: Experiment[] = [];
  /** Values chosen for each experiment's settings, by experiment id. */
  inputs: Record<string, Record<string, Value>> = {};
  loaded = false;

  constructor() {
    makeAutoObservable(this, {}, {autoBind: true});
    makePersistable(this, {
      name: 'ExperimentStore',
      properties: ['inputs'],
      storage: AsyncStorage,
    });
  }

  get all(): Experiment[] {
    return [...BUILT_IN_EXPERIMENTS, ...this.mine];
  }

  find(id?: string): Experiment | undefined {
    return id ? this.all.find(e => e.id === id) : undefined;
  }

  async load() {
    if (!(await RNFS.exists(EXPERIMENTS_DIR))) {
      await RNFS.mkdir(EXPERIMENTS_DIR);
    }
    const found: Experiment[] = [];
    for (const item of await RNFS.readDir(EXPERIMENTS_DIR)) {
      if (item.isFile() && item.name.endsWith('.json')) {
        try {
          const exp = JSON.parse(
            await RNFS.readFile(item.path, 'utf8'),
          ) as Experiment;
          if (exp?.id && Array.isArray(exp.phases)) {
            found.push({...exp, builtIn: false, family: 'mine'});
          }
        } catch {
          // a file that is not an experiment is left alone
        }
      }
    }
    found.sort((a, b) => a.name.localeCompare(b.name));
    runInAction(() => {
      this.mine = found;
      this.loaded = true;
    });
  }

  /** Saves your own experiment. Built-in ones cannot be changed. */
  async save(exp: Experiment): Promise<Problem[]> {
    if (BUILT_IN_EXPERIMENTS.some(b => b.id === exp.id)) {
      throw new Error(
        'Built-in experiments cannot be changed. Make a copy first.',
      );
    }
    const clean: Experiment = {
      ...exp,
      builtIn: false,
      family: 'mine',
      format: FORMAT_VERSION,
    };
    if (!(await RNFS.exists(EXPERIMENTS_DIR))) {
      await RNFS.mkdir(EXPERIMENTS_DIR);
    }
    await RNFS.writeFile(
      fileOf(clean.id),
      JSON.stringify(clean, null, 2),
      'utf8',
    );
    runInAction(() => {
      this.mine = [...this.mine.filter(e => e.id !== clean.id), clean].sort(
        (a, b) => a.name.localeCompare(b.name),
      );
    });
    return checkExperiment(clean);
  }

  async remove(id: string) {
    await RNFS.unlink(fileOf(id)).catch(() => undefined);
    runInAction(() => {
      this.mine = this.mine.filter(e => e.id !== id);
      delete this.inputs[id];
    });
  }

  /** A copy you can change, starting exactly as the original. */
  async copy(exp: Experiment): Promise<Experiment> {
    const names = new Set(this.mine.map(e => e.name));
    let name = `${exp.name.replace(/^(Study|Chamber): /, '')} (copy)`;
    for (let i = 2; names.has(name); i++) {
      name = `${exp.name.replace(/^(Study|Chamber): /, '')} (copy ${i})`;
    }
    const copy: Experiment = {
      ...JSON.parse(JSON.stringify(exp)),
      id: newId(),
      name,
      builtIn: false,
      family: 'mine',
      basedOn: exp.id,
    };
    // The copy starts with the settings last used on the original.
    for (const input of copy.inputs ?? []) {
      const v = this.inputs[exp.id]?.[input.name];
      if (v !== undefined) {
        input.value = v;
      }
    }
    await this.save(copy);
    return copy;
  }

  async create(): Promise<Experiment> {
    const exp = blankExperiment();
    await this.save(exp);
    return exp;
  }

  /** Reads a shared file. A file whose id is taken becomes a new experiment. */
  async importText(
    text: string,
  ): Promise<{experiment?: Experiment; problems: Problem[]}> {
    const r = parseExperimentFile(text);
    if (!r.experiment) {
      return r;
    }
    const exp = {...r.experiment};
    if (this.find(exp.id)) {
      exp.id = newId();
    }
    await this.save(exp);
    return {experiment: exp, problems: r.problems};
  }

  exportText(exp: Experiment): string {
    const out: Partial<Experiment> = {...exp};
    delete out.builtIn;
    delete out.family;
    return JSON.stringify(out, null, 2);
  }

  inputsFor(exp: Experiment): Record<string, Value> {
    const out: Record<string, Value> = {};
    for (const input of exp.inputs ?? []) {
      out[input.name] = this.inputs[exp.id]?.[input.name] ?? input.value;
    }
    return out;
  }

  setInput(expId: string, name: string, value: Value) {
    this.inputs = {
      ...this.inputs,
      [expId]: {...this.inputs[expId], [name]: value},
    };
  }
}

export const experimentStore = new ExperimentStore();
