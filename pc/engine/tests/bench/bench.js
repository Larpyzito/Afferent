// Times prompt reading and writing on one model: node bench.js <exe> <model> <gpu layers>
const {spawn} = require('child_process');
const [exe, model, ngl] = process.argv.slice(2);
const e = spawn(exe, [], {stdio: ['pipe', 'pipe', 'ignore']});
let buf = '', id = 0;
const waiting = new Map();
e.stdout.on('data', d => {
  buf += d;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const l = buf.slice(0, i);
    buf = buf.slice(i + 1);
    const m = JSON.parse(l);
    if (m.id && (m.result || m.error)) waiting.get(m.id)?.(m), waiting.delete(m.id);
  }
});
const call = (op, p) => new Promise(r => { const n = ++id; waiting.set(n, r); e.stdin.write(JSON.stringify({id: n, op, p}) + '\n'); });
(async () => {
  let t = Date.now();
  const l = await call('load', {model, n_ctx: 2048, n_gpu_layers: Number(ngl), n_threads: 8});
  if (l.error) { console.log('load failed:', l.error); process.exit(1); }
  console.log(`load ${((Date.now() - t) / 1000).toFixed(1)} s, ${l.result.n_layer} layers, ${ngl} on the card`);
  const prompt = 'The history of the bicycle begins in the early nineteenth century. '.repeat(12);
  await call('completion', {prompt: 'Hi', n_predict: 1, temperature: 0});
  t = Date.now();
  const r = await call('completion', {prompt, n_predict: 32, temperature: 0, top_k: 1});
  const s = (Date.now() - t) / 1000;
  console.log(`read ${r.result.tokens_evaluated} tokens and wrote ${r.result.tokens_predicted} in ${s.toFixed(1)} s`);
  await call('clear', {});
  t = Date.now();
  const r2 = await call('completion', {prompt: prompt.replace('bicycle', 'train'), n_predict: 1, temperature: 0, top_k: 1});
  console.log(`reading again (shaders ready): ${(r2.result.tokens_evaluated / ((Date.now() - t) / 1000)).toFixed(0)} tokens/s`);
  t = Date.now();
  const w = await call('completion', {prompt: prompt + r.result.text, n_predict: 64, temperature: 0, top_k: 1});
  console.log(`writing speed: ${(w.result.tokens_predicted / ((Date.now() - t) / 1000)).toFixed(2)} tokens/s (prompt already read)`);
  e.stdin.end();
})();
