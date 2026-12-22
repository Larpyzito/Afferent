// Writes the same reply at several strengths of one dial built by the app.
const {spawn} = require('child_process');
const fs = require('fs');
const [exe, model, store, dialId] = process.argv.slice(2);
const s = JSON.parse(fs.readFileSync(store, 'utf8'));
const dial = s.models[model].dials.find(d => d.id === dialId);
const e = spawn(exe, [], {stdio: ['pipe', 'pipe', 'ignore']});
let buf = '', id = 0;
const waiting = new Map();
e.stdout.on('data', d => {
  buf += d;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const m = JSON.parse(buf.slice(0, i));
    buf = buf.slice(i + 1);
    if (m.id && (m.result !== undefined || m.error)) waiting.get(m.id)?.(m), waiting.delete(m.id);
  }
});
const call = (op, p) => new Promise(r => { const n = ++id; waiting.set(n, r); e.stdin.write(JSON.stringify({id: n, op, p}) + '\n'); });
(async () => {
  await call('load', {model, n_ctx: 4096, n_gpu_layers: 999});
  console.log(`${dialId}: layer ${dial.layer}, file ${dial.path.split(/[\\/]/).pop()}`);
  for (const coeff of [0, 1, 2, 3]) {
    await call('set', {timing: 'whole', dials: coeff ? [{id: dial.id, path: dial.path, layer: dial.layer, coeff, mode: 'add', center: dial.center}] : []});
    await call('clear', {});
    const r = await call('completion', {messages: [{role: 'user', content: 'Describe your morning in two sentences.'}], n_predict: 70, temperature: 0, top_k: 1, penalty_repeat: 1, seed: 42});
    console.log(`\n[${coeff}] ${r.error || r.result.text.trim()}`);
  }
  e.stdin.end();
})();
