// Runs one piece of experiment code in QuickJS (WebAssembly). The code sees only the calls
// in PRELUDE; each one blocks this thread until the app answers, as on the phone.
const {parentPort} = require('worker_threads');
const {newQuickJSWASMModule} = require('quickjs-emscripten');

const PRELUDE = `
var vars = JSON.parse(__vars);
function __call(name, arg) {
  var r = __host(name, JSON.stringify(arg === undefined ? null : arg));
  return r === null || r === undefined || r === '' ? null : JSON.parse(r);
}
function generate(o) { return __call('generate', o); }
function choose(o) { return __call('choose', o); }
function setDials(o) { return __call('setDials', o); }
function setLoras(o) { return __call('setLoras', o); }
function readDials(o) { return __call('readDials', o); }
function random(stream) { return __call('random', stream === undefined ? null : stream); }
function record(row) { return __call('record', row); }
function log() {
  var parts = [];
  for (var i = 0; i < arguments.length; i++) {
    var x = arguments[i];
    parts.push(typeof x === 'string' ? x : JSON.stringify(x));
  }
  return __call('log', parts.join(' '));
}
var console = {log: log, warn: log, error: log, info: log};
var __finished = false, __failure = null;
`;

const decoder = new TextDecoder();
const encoder = new TextEncoder();

parentPort.on('message', async ({source, vars, timeMs, memoryMb, shared}) => {
  const ctl = new Int32Array(shared, 0, 4);
  const data = new Uint8Array(shared, 16);
  const QuickJS = await newQuickJSWASMModule();
  const rt = QuickJS.newRuntime();
  rt.setMemoryLimit(Math.max(4, memoryMb) * 1024 * 1024);
  rt.setMaxStackSize(1024 * 1024);
  let hostMs = 0;
  const start = Date.now();
  let timedOut = false;
  rt.setInterruptHandler(() => {
    timedOut = Date.now() - start - hostMs > timeMs;
    return timedOut;
  });
  const ctx = rt.newContext();
  // The thread is ended after each run, which frees everything; QuickJS's own shutdown
  // would insist every value had been released first.
  const finish = out => parentPort.postMessage({type: 'done', ...out});
  try {
    const host = ctx.newFunction('__host', (nameH, argsH) => {
      const name = ctx.getString(nameH);
      const args = ctx.getString(argsH);
      const t0 = Date.now();
      Atomics.store(ctl, 0, 0);
      parentPort.postMessage({type: 'call', name, args});
      Atomics.wait(ctl, 0, 0);
      hostMs += Date.now() - t0;
      const isError = Atomics.load(ctl, 1) === 1;
      const text = decoder.decode(data.slice(0, Atomics.load(ctl, 2)));
      if (isError) {
        return {error: ctx.newError(text)};
      }
      return Atomics.load(ctl, 3) === 1 ? ctx.null : ctx.newString(text);
    });
    ctx.setProp(ctx.global, '__host', host);
    host.dispose();
    const v = ctx.newString(JSON.stringify(vars ?? {}));
    ctx.setProp(ctx.global, '__vars', v);
    v.dispose();
    const code = `${PRELUDE}\n(async function () {\n${source}\n})().then(function () { __finished = true; }, function (e) { __failure = e && e.stack ? String(e) + '\\n' + e.stack : String(e); });`;
    const r = ctx.evalCode(code, 'experiment-code.js');
    if (r.error) {
      const e = ctx.dump(r.error);
      r.error.dispose();
      return finish({error: timedOut ? `The code ran past its time limit of ${timeMs / 1000} s (time spent on the model does not count)` : String(e?.message ?? JSON.stringify(e))});
    }
    r.value.dispose();
    for (;;) {
      const jobs = rt.executePendingJobs();
      if (jobs.error) {
        const e = ctx.dump(jobs.error);
        jobs.error.dispose();
        return finish({error: timedOut ? `The code ran past its time limit of ${timeMs / 1000} s (time spent on the model does not count)` : String(e?.message ?? JSON.stringify(e))});
      }
      if (jobs.value === 0) {
        break;
      }
    }
    const failure = ctx.dump(ctx.getProp(ctx.global, '__failure'));
    if (failure) {
      return finish({error: timedOut ? `The code ran past its time limit of ${timeMs / 1000} s (time spent on the model does not count)` : String(failure)});
    }
    if (!ctx.dump(ctx.getProp(ctx.global, '__finished'))) {
      return finish({error: 'The code waited for something that never came (a promise that never settles)'});
    }
    const out = ctx.dump(ctx.getProp(ctx.global, 'vars'));
    return finish({vars: out ?? {}});
  } catch (e) {
    const msg = /memory/i.test(String(e?.message)) ? `The code ran out of memory (its limit is ${memoryMb} MB)` : String(e?.message ?? e);
    try {
      finish({error: msg});
    } catch {
      parentPort.postMessage({type: 'done', error: msg});
    }
  }
});

module.exports = {encoder};
