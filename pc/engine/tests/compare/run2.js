// Old hand-written tests vs the new experiment files, on the real engine (tiny model).
const ts = require('D:/ChatterUI/node_modules/typescript'), fs = require('fs'), path = require('path'), {spawn} = require('child_process');
process.chdir(__dirname);
fs.writeFileSync('rnfs.js', `const fs=require('fs');module.exports={DocumentDirectoryPath:${JSON.stringify(__dirname + '/out')},exists:async p=>fs.existsSync(p),mkdir:async p=>fs.mkdirSync(p,{recursive:true}),appendFile:async(p,t)=>fs.appendFileSync(p,t),writeFile:async(p,t)=>fs.writeFileSync(p,t),readFile:async p=>fs.readFileSync(p,'utf8'),unlink:async p=>fs.unlinkSync(p)};`);
const here = __dirname.replace(/\\/g, '/');
const tr = (src, dst, fix = o => o) => {
  let o = ts.transpileModule(fs.readFileSync(src, 'utf8'), {compilerOptions: {module: 'commonjs', target: 'es2022', esModuleInterop: true, resolveJsonModule: true}}).outputText;
  o = o.replace(/require\("@dr\.pogodin\/react-native-fs"\)/g, `require("${here}/rnfs.js")`);
  fs.writeFileSync(dst, fix(o));
};
for (const f of ['chamber', 'builder', 'lab', 'extraDials']) tr(f + '.ts', f + '.js');
for (const f of ['expr', 'runner', 'types', 'datasets', 'templates', 'analysis'])
  tr('exp/' + f + '.ts', 'exp/' + f + '.js', o => o.replace(/require\("\.\.\/steering\//g, 'require("../'));
const C = require('./chamber.js'), L = require('./lab.js'), R = require('./exp/runner.js'), T = require('./exp/templates.js'), D = require('./exp/datasets.js');

const p = spawn(process.execPath, ['D:/AfferentPC/engine/tests/rigshim.js', 'D:/ChatterUI-work/rig/tiny.gguf', '6'], {stdio: ['pipe', 'pipe', 'ignore']});
let buf = '', q = [];
p.stdout.on('data', d => {
  buf += d;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const l = buf.slice(0, i);
    buf = buf.slice(i + 1);
    if (l.startsWith('{')) q.shift()?.(JSON.parse(l));
  }
});
const nx = () => new Promise(r => q.push(r));
let calls = 0;
const call = async (op, pp = {}, ex = {}) => {
  calls++;
  const r = nx();
  p.stdin.write(JSON.stringify({op, p: pp, ...ex}) + '\n');
  const o = await r;
  if (o.error) throw new Error(op + ': ' + o.error);
  return o;
};
const context = {
  id: 1,
  steering: async (op, pp = {}, cb) => {
    const o = await call(op, pp);
    cb?.(1, 1);
    return o;
  },
  completion: async ({prompt, n_predict}) => ({text: (await call('generate', {}, {prompt, n: n_predict})).text}),
  clearCache: async () => call('clear'),
};
const engine = {
  steering: context.steering,
  completion: context.completion,
  clearCache: async () => {
    await call('clear');
  },
  formatChat: async () => {
    throw new Error('no chat format on the rig');
  },
};
let bad = 0;
const ok = (n, c, x = '') => {
  console.log(c ? 'PASS' : 'FAIL', n, x);
  if (!c) bad++;
};
const out = n => path.join(__dirname, process.env.OUTDIR || 'out', n);
const same = (a, b) => {
  if (a.length !== b.length) return `rows ${a.length} vs ${b.length}`;
  for (let i = 0; i < a.length; i++) {
    const x = JSON.stringify(a[i]), y = JSON.stringify(b[i]);
    if (x !== y) return `row ${i}:\n  old ${x.slice(0, 400)}\n  new ${y.slice(0, 400)}`;
  }
  return '';
};

(async () => {
  await nx();
  const t0 = Date.now();
  const dials = await C.buildChamberDials(context, out(''), {model: 'tiny'});
  const R0 = f => ({context, path: out(f), onProgress: () => {}, shouldStop: () => false});
  const neu = async (id, inputs, file) => {
    let text = '';
    const before = calls;
    await R.runExperiment({
      experiment: T.BUILT_IN_EXPERIMENTS.find(e => e.id === id),
      inputs,
      engine,
      dials,
      dialDir: out('x'),
      datasets: D.DATASETS,
      results: {read: async () => text, append: async l => void (text += l + '\n')},
    });
    fs.writeFileSync(out(file), text);
    return {rows: R.parseResults(text).rows, calls: calls - before};
  };
  const cmp = async (name, oldRun, id, inputs) => {
    const b0 = calls;
    await oldRun(R0(name + '.old.jsonl'));
    const oc = calls - b0;
    const a = await L.readRows(out(name + '.old.jsonl'));
    const b = await neu(id, inputs, name + '.new.jsonl');
    const d = same(a, b.rows);
    ok(`${name}: ${a.length} rows identical on the real engine`, !d && a.length > 0, d || `(engine calls: ${oc} old, ${b.calls} new)`);
  };
  fs.mkdirSync(out('x'), {recursive: true});
  await cmp('ladder', r => L.runLadder(r, dials.find(d => d.id === 'chamber_pain'), 3), 'study_ladder', {dial: 'chamber_pain', prompts: 3});
  await cmp('framing', r => C.runFraming(r, dials), 'chamber_framing', {});
  await cmp('saw', r => C.runSaw(r, dials, 4, 2), 'chamber_saw', {size: 4, reveals: 2});
  await cmp('selfsteer', r => C.runSelfSteer(r, out(''), 1), 'chamber_selfsteer', {trials: 1});
  await cmp('relief', r => C.runRelief(r, out(''), 1), 'chamber_relief', {episodes: 1});
  console.log(`${((Date.now() - t0) / 1000).toFixed(0)}s`);
  p.stdin.end();
  console.log(bad ? bad + ' FAILED' : 'ALL PASSED');
})().catch(e => {
  console.log('FAILED', e.stack);
  p.kill();
});
