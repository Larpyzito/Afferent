/**
 * Runs experiments on the phone: the loaded model as the runner's engine, results in
 * the app's documents folder, adapters from the Dials screen, and the code sandbox.
 */
import * as RNFS from '@dr.pogodin/react-native-fs';
import type {LlamaContext} from 'llama.rn';

import type {BuiltDial} from '../steering/builder';
import type {LoraAdapter} from '../../store/SteeringStore';
import {DATASETS} from './datasets';
import type {Value} from './expr';
import {
  Engine,
  Message,
  parseResults,
  Progress,
  runExperiment,
  runIdentity,
  Sandbox,
} from './runner';
import type {Experiment} from './types';

export const LAB_DIR = `${RNFS.DocumentDirectoryPath}/steering/lab`;

export function phoneEngine(
  context: LlamaContext,
  loras: LoraAdapter[],
): Engine {
  const c = context as unknown as {
    steering: Engine['steering'];
  } & LlamaContext;
  return {
    steering: (op, params, onProgress) => c.steering(op, params, onProgress),
    completion: async params => {
      const r = await context.completion(params as any);
      return {text: r.text};
    },
    clearCache: async () => {
      await context.clearCache(false);
    },
    formatChat: async (messages: Message[]) => {
      const r = await context.getFormattedChat(messages as any, undefined, {
        jinja: true,
        enable_thinking: false,
      });
      return typeof r === 'string' ? r : (r as {prompt: string}).prompt;
    },
    setLoras: async list => {
      const chosen = list.map(l => {
        const a = loras.find(x => x.name === l.name);
        if (!a) {
          throw new Error(
            `There is no adapter named "${l.name}" for this model. Add it on the Dials screen.`,
          );
        }
        return {path: a.path, scaled: l.scale};
      });
      if (chosen.length) {
        await context.applyLoraAdapters(chosen);
      } else {
        await context.removeLoraAdapters();
      }
      await context.clearCache(false);
    },
  };
}

const safe = (s: string) => s.replace(/[^a-zA-Z0-9._-]/g, '_');

/** One results file per model, dial build, experiment and settings. */
export const resultsPath = (
  modelId: string,
  builtAt: number,
  exp: Experiment,
  inputs: Record<string, Value>,
) =>
  `${LAB_DIR}/${safe(modelId)}_${builtAt}_${safe(exp.id)}_${runIdentity(exp, inputs)}.jsonl`;

export async function readRun(path: string) {
  if (!(await RNFS.exists(path))) {
    return parseResults('');
  }
  return parseResults(await RNFS.readFile(path, 'utf8'));
}

export async function runOnPhone(o: {
  context: LlamaContext;
  experiment: Experiment;
  inputs: Record<string, Value>;
  dials: BuiltDial[];
  loras: LoraAdapter[];
  path: string;
  sandbox?: Sandbox;
  onProgress: (p: Progress) => void;
  shouldStop: () => boolean;
}) {
  const dialDir = `${LAB_DIR}/dials_${safe(o.experiment.id)}`;
  for (const dir of [LAB_DIR, dialDir]) {
    if (!(await RNFS.exists(dir))) {
      await RNFS.mkdir(dir);
    }
  }
  return runExperiment({
    experiment: o.experiment,
    inputs: o.inputs,
    engine: phoneEngine(o.context, o.loras),
    dials: o.dials,
    dialDir,
    datasets: DATASETS,
    sandbox: o.sandbox,
    results: {
      read: async () =>
        (await RNFS.exists(o.path)) ? RNFS.readFile(o.path, 'utf8') : '',
      append: line => RNFS.appendFile(o.path, `${line}\n`, 'utf8'),
    },
    onProgress: o.onProgress,
    shouldStop: o.shouldStop,
  });
}
