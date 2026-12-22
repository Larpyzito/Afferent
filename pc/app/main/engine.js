// Runs afferent-engine.exe and talks to it one JSON line at a time. If the engine stops
// (a model too large for memory, a bad file), it is started again and the caller gets an
// error saying so; the app itself keeps running.
const {spawn} = require('child_process');
const fs = require('fs');
const path = require('path');
const {EventEmitter} = require('events');

class Engine extends EventEmitter {
  constructor(candidates) {
    super();
    this.candidates = candidates;
    this.proc = null;
    this.nextId = 1;
    this.waiting = new Map();
    this.restarts = 0;
    this.loaded = null;
    this.exe = null;
  }

  /** The graphics card build when present, else the CPU build. */
  pickExe() {
    for (const c of this.candidates) {
      if (c.kind === 'vulkan' && this.noVulkan) {
        continue;
      }
      if (fs.existsSync(c.path)) {
        return c;
      }
    }
    throw new Error('afferent-engine.exe was not found. Build it first (engine\\build-vulkan.bat or engine\\build.bat).');
  }

  start() {
    const choice = this.pickExe();
    this.exe = choice;
    const proc = spawn(choice.path, [], {
      cwd: path.dirname(choice.path),
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    this.proc = proc;
    let ready = false;
    this.once('ready', () => {
      ready = true;
    });
    let buf = '';
    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', d => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        this.onLine(line);
      }
    });
    let log = '';
    proc.stderr.setEncoding('utf8');
    proc.stderr.on('data', d => {
      log = (log + d).slice(-20000);
      this.emit('log', d);
    });
    proc.on('exit', code => {
      if (this.proc !== proc) {
        return;
      }
      // The graphics card engine needs a Vulkan driver; without one it cannot start.
      // Then the CPU engine takes over for the rest of the session.
      if (!ready && choice.kind === 'vulkan') {
        this.noVulkan = true;
        this.proc = null;
        this.emit('log', 'The graphics card engine could not start; using the CPU engine.\n');
        this.start();
        return;
      }
      this.proc = null;
      const reason =
        code === 0
          ? 'The engine closed'
          : `The engine stopped unexpectedly (code ${code}). This usually means the model did not fit in memory. It has been restarted; load a model again, perhaps with fewer layers on the graphics card or a smaller context.`;
      for (const [, w] of this.waiting) {
        w.reject(new Error(reason));
      }
      this.waiting.clear();
      const wasLoaded = this.loaded;
      this.loaded = null;
      this.emit('status', this.status());
      if (code !== 0) {
        this.restarts++;
        this.emit('crash', {code, reason, model: wasLoaded, log: log.slice(-3000)});
        setTimeout(() => this.start(), 500);
      }
    });
    this.emit('status', this.status());
  }

  onLine(line) {
    if (!line.startsWith('{')) {
      return;
    }
    let m;
    try {
      m = JSON.parse(line);
    } catch {
      return;
    }
    if (m.ready) {
      this.emit('ready', m);
      return;
    }
    const w = this.waiting.get(m.id);
    if (!w) {
      return;
    }
    if (m.progress) {
      this.emit('progress', {id: m.id, done: m.progress[0], total: m.progress[1]});
    } else if (m.token !== undefined) {
      this.emit('token', {id: m.id, text: m.token});
    } else if (m.error !== undefined) {
      this.waiting.delete(m.id);
      w.reject(new Error(m.error));
    } else {
      this.waiting.delete(m.id);
      w.resolve(m.result);
    }
  }

  /** Sends one request; returns {id, promise} so progress and tokens can be matched. */
  request(op, p = {}) {
    if (!this.proc) {
      this.start();
    }
    const id = this.nextId++;
    const promise = new Promise((resolve, reject) => {
      this.waiting.set(id, {resolve, reject});
      this.proc.stdin.write(`${JSON.stringify({id, op, p})}\n`);
    });
    return {id, promise};
  }

  async call(op, p = {}) {
    const r = await this.request(op, p).promise;
    if (op === 'load') {
      this.loaded = {path: p.model, info: r, settings: p};
      this.emit('status', this.status());
    } else if (op === 'unload') {
      this.loaded = null;
      this.emit('status', this.status());
    }
    return r;
  }

  stop() {
    if (this.proc) {
      this.proc.stdin.write('{"op":"stop"}\n');
    }
  }

  status() {
    return {
      running: !!this.proc,
      exe: this.exe && this.exe.kind,
      loaded: this.loaded,
      restarts: this.restarts,
    };
  }

  close() {
    const p = this.proc;
    this.proc = null;
    if (p) {
      p.stdin.end();
      setTimeout(() => p.kill(), 3000);
    }
  }
}

module.exports = {Engine};
