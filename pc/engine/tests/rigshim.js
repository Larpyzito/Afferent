// Lets the phone engine's PC test suites (written for the old test rig) run against
// afferent-engine.exe: same arguments and same one-line protocol as the rig.
//   node rigshim.js <model.gguf> <threads>
const {spawn} = require('child_process');
const path = require('path');
const exe = process.env.SHIM_EXE || path.join(__dirname, '..', 'build', 'afferent-engine.exe');
const env = {...process.env};
if (env.RIG_NO_CB) env.AFFERENT_NO_STEERING = '1';
const e = spawn(exe, [], {env, stdio: ['pipe', 'pipe', process.env.SHIM_LOG ? 'inherit' : 'ignore']});
let buf = '';
let id = 0;
const waiting = new Map();
const out = o => process.stdout.write(JSON.stringify(o) + '\n');
e.stdout.on('data', d => {
  buf += d;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const l = buf.slice(0, i);
    buf = buf.slice(i + 1);
    if (!l.startsWith('{')) continue;
    const m = JSON.parse(l);
    if (m.ready) continue;
    if (m.progress || m.token !== undefined) continue;
    const cb = waiting.get(m.id);
    if (!cb) continue;
    waiting.delete(m.id);
    cb(m);
  }
});
const call = (op, p) =>
  new Promise(r => {
    const n = ++id;
    waiting.set(n, r);
    e.stdin.write(JSON.stringify({id: n, op, p}) + '\n');
  });
const reply = m => out(m.error !== undefined ? {error: m.error} : m.result);
(async () => {
  const loaded = await call('load', {model: process.argv[2], n_ctx: 2048, n_batch: 512, n_ubatch: 512, n_threads: Number(process.argv[3] || 6), ...(process.env.SHIM_NCTX && {n_ctx: Number(process.env.SHIM_NCTX)}), ...(process.env.SHIM_NGL && {n_gpu_layers: Number(process.env.SHIM_NGL)})});
  if (loaded.error) {
    out({error: 'load'});
    process.exit(1);
  }
  out({ready: true});
  let lb = '';
  let chain = Promise.resolve();
  process.stdin.on('data', d => {
    lb += d;
    let i;
    while ((i = lb.indexOf('\n')) >= 0) {
      const line = lb.slice(0, i);
      lb = lb.slice(i + 1);
      if (!line.trim()) continue;
      const q = JSON.parse(line);
      chain = chain.then(async () => {
        if (q.op === 'generate') {
          const r = await call('completion', {prompt: q.prompt, n_predict: q.n, temperature: 0, top_k: 1, penalty_repeat: 1, stop: []});
          out(r.error !== undefined ? {error: r.error} : {text: r.result.text, n: r.result.tokens_predicted});
        } else if (q.op === 'lora') {
          reply(await call('lora', {list: (q.p.list || []).map(x => ({path: x.path, scaled: x.scale}))}));
        } else {
          reply(await call(q.op, q.p || {}));
        }
      });
    }
  });
  process.stdin.on('end', () => chain.then(() => e.stdin.end()));
  e.on('exit', c => process.exit(c ?? 0));
})();
