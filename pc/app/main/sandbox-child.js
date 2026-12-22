// The sandbox process: holds the QuickJS thread and passes its requests to the app.
const {Worker} = require('worker_threads');
const path = require('path');

const SIZE = 16 * 1024 * 1024;
const shared = new SharedArrayBuffer(16 + SIZE);
const ctl = new Int32Array(shared, 0, 4);
const data = new Uint8Array(shared, 16);
const encoder = new TextEncoder();
let worker = null;

process.parentPort.on('message', e => {
  const m = e.data;
  if (m.type === 'run') {
    worker = new Worker(path.join(__dirname, 'sandbox-worker.js'));
    worker.on('message', w => {
      if (w.type === 'call') {
        process.parentPort.postMessage({type: 'call', name: w.name, args: w.args});
      } else if (w.type === 'done') {
        process.parentPort.postMessage(w);
        worker.terminate();
        worker = null;
      }
    });
    worker.on('error', err => {
      const msg = /memory/i.test(err.message) ? `The code ran out of memory (its limit is ${m.memoryMb} MB)` : err.message;
      process.parentPort.postMessage({type: 'done', error: msg});
      worker = null;
    });
    worker.postMessage({source: m.source, vars: m.vars, timeMs: m.timeMs, memoryMb: m.memoryMb, shared});
  } else if (m.type === 'reply') {
    let bytes = encoder.encode(m.value ?? '');
    let isError = m.isError;
    if (bytes.length > SIZE) {
      bytes = encoder.encode('The answer is too large to hand to the code');
      isError = true;
    }
    data.set(bytes);
    Atomics.store(ctl, 1, isError ? 1 : 0);
    Atomics.store(ctl, 2, bytes.length);
    Atomics.store(ctl, 3, m.value === null ? 1 : 0);
    Atomics.store(ctl, 0, 1);
    Atomics.notify(ctl, 0);
  }
});
