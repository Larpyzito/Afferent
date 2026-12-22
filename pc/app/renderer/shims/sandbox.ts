// The phone's sandbox code, with the desktop's sandbox process behind it.
import {afferent} from '../api';
import {makeSandbox} from '../../../../src/services/experiments/sandbox';

export {SANDBOX_CALLS} from '../../../../src/services/experiments/sandbox';

export const sandbox = makeSandbox(
  {
    run: (source, vars, timeMs, memoryMb) => afferent.sandbox.run(source, vars, timeMs, memoryMb),
    reply: (id, value, isError) => void afferent.sandbox.reply(id, value, isError),
    abort: () => void afferent.sandbox.abort(),
  },
  {
    addListener: (_event: string, fn: (c: unknown) => void) => {
      const off = afferent.sandbox.onCall(fn);
      return {remove: off};
    },
  },
);
