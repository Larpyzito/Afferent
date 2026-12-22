/**
 * The code sandbox, as the runner sees it. The code itself runs in a separate Hermes
 * engine inside an isolated Android process (android/app/src/main/java/com/pocketpalai/
 * sandbox). Each request it makes arrives here, is checked against the list below, and
 * goes through the same step code as the matching experiment step.
 */
import {NativeEventEmitter, NativeModules, Platform} from 'react-native';

import type {Value} from './expr';
import type {Sandbox, SandboxApi} from './runner';

interface NativeSandbox {
  run(
    source: string,
    vars: string,
    timeMs: number,
    memoryMb: number,
  ): Promise<string>;
  reply(id: number, value: string, isError: boolean): void;
  abort(): void;
}

const native: NativeSandbox | undefined =
  Platform.OS === 'android' ? NativeModules.AfferentSandbox : undefined;

/** Everything code can ask for. Anything else is refused. */
export const SANDBOX_CALLS: Array<keyof SandboxApi> = [
  'generate',
  'choose',
  'setDials',
  'setLoras',
  'readDials',
  'random',
  'record',
  'log',
];

/** Builds a Sandbox from the native module; exported for tests. */
export function makeSandbox(
  m: NativeSandbox,
  events: {addListener(e: string, f: (x: any) => void): {remove(): void}},
): Sandbox & {abort(): void} {
  let busy = false;
  return {
    abort: () => m.abort(),
    async run(source, vars, api, limits) {
      if (busy) {
        throw new Error('Another piece of code is already running');
      }
      busy = true;
      const sub = events.addListener(
        'AfferentSandboxCall',
        async ({id, name, args}: {id: number; name: string; args: string}) => {
          try {
            if (!SANDBOX_CALLS.includes(name as keyof SandboxApi)) {
              throw new Error(`There is no "${name}" for code to call`);
            }
            const fn = api[name as keyof SandboxApi] as (
              a: Value,
            ) => Promise<Value>;
            const r = await fn(JSON.parse(args) as Value);
            m.reply(id, JSON.stringify(r ?? null), false);
          } catch (e) {
            m.reply(id, (e as Error)?.message ?? String(e), true);
          }
        },
      );
      try {
        const out = JSON.parse(
          await m.run(
            source,
            JSON.stringify(vars),
            limits.timeMs,
            limits.memoryMb,
          ),
        ) as {vars?: Record<string, Value>; error?: string};
        if (out.error !== undefined) {
          throw new Error(out.error);
        }
        return out.vars ?? {};
      } finally {
        sub.remove();
        busy = false;
      }
    },
  };
}

export const sandbox: (Sandbox & {abort(): void}) | undefined = native
  ? makeSandbox(native, new NativeEventEmitter(NativeModules.AfferentSandbox))
  : undefined;
