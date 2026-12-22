// Starts the sandbox process and passes messages between it and the window. Stop ends
// the whole process at once, even in the middle of a run.
const {utilityProcess} = require('electron');
const path = require('path');

class Sandbox {
  constructor(sendToWindow) {
    this.send = sendToWindow;
    this.child = null;
    this.running = null;
    this.nextId = 1;
    this.callId = null;
  }

  ensure() {
    if (this.child) {
      return this.child;
    }
    const child = utilityProcess.fork(path.join(__dirname, 'sandbox-child.js'), [], {
      serviceName: 'Afferent code sandbox',
      stdio: 'ignore',
    });
    child.on('message', m => {
      if (m.type === 'call') {
        this.callId = this.nextId++;
        this.send('sandbox:call', {id: this.callId, name: m.name, args: m.args});
      } else if (m.type === 'done') {
        const r = this.running;
        this.running = null;
        r?.resolve(JSON.stringify(m.error !== undefined ? {error: m.error} : {vars: m.vars}));
      }
    });
    child.on('exit', () => {
      if (this.child === child) {
        this.child = null;
      }
      const r = this.running;
      this.running = null;
      r?.resolve(JSON.stringify({error: 'The sandbox stopped in the middle of the code, most likely out of memory or stopped. It starts fresh next time.'}));
    });
    this.child = child;
    return child;
  }

  run(source, varsJson, timeMs, memoryMb) {
    if (this.running) {
      return Promise.resolve(JSON.stringify({error: 'Another piece of code is already running'}));
    }
    const child = this.ensure();
    return new Promise(resolve => {
      this.running = {resolve};
      child.postMessage({type: 'run', source, vars: JSON.parse(varsJson), timeMs, memoryMb});
    });
  }

  reply(id, value, isError) {
    if (this.child && id === this.callId) {
      this.child.postMessage({type: 'reply', value, isError});
    }
  }

  abort() {
    const c = this.child;
    this.child = null;
    c?.kill();
  }
}

module.exports = {Sandbox};
