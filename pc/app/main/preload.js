// The only things the window can ask of the rest of the computer.
const {contextBridge, ipcRenderer} = require('electron');

const call = async (channel, ...args) => {
  const r = await ipcRenderer.invoke(channel, ...args);
  if (!r.ok) {
    throw new Error(r.error);
  }
  return r.value;
};
const listen = channel => fn => {
  const f = (_e, payload) => fn(payload);
  ipcRenderer.on(channel, f);
  return () => ipcRenderer.removeListener(channel, f);
};

contextBridge.exposeInMainWorld('afferent', {
  engine: {
    call: (op, p, tag) => call('engine:call', op, p, tag),
    stop: () => call('engine:stop'),
    status: () => call('engine:status'),
    onStatus: listen('engine:status'),
    onStarted: listen('engine:started'),
    onProgress: listen('engine:progress'),
    onToken: listen('engine:token'),
    onCrash: listen('engine:crash'),
  },
  files: {
    dataDir: () => call('files:dataDir'),
    dataDirSync: () => ipcRenderer.sendSync('files:dataDirSync'),
    copyIn: (from, to) => call('files:copyIn', from, to),
    size: p => call('files:size', p),
    exists: p => call('files:exists', p),
    read: p => call('files:read', p),
    write: (p, text) => call('files:write', p, text),
    append: (p, text) => call('files:append', p, text),
    list: p => call('files:list', p),
    remove: p => call('files:remove', p),
    mkdir: p => call('files:mkdir', p),
    showFolder: p => call('files:showFolder', p),
  },
  dialog: {
    pickModel: () => call('dialog:pickModel'),
    fileInfo: p => call('dialog:fileInfo', p),
    pickFile: (title, extensions) => call('dialog:pickFile', title, extensions),
    saveText: (name, text) => call('dialog:saveText', name, text),
  },
  sandbox: {
    run: (source, vars, timeMs, memoryMb) => call('sandbox:run', source, vars, timeMs, memoryMb),
    reply: (id, value, isError) => call('sandbox:reply', id, value, isError),
    abort: () => call('sandbox:abort'),
    onCall: listen('sandbox:call'),
  },
  power: {
    keepAwake: on => call('power:keepAwake', on),
  },
});
