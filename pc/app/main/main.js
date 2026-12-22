// Afferent for PC: the main process. It owns the window, the engine and the files; the
// window's own code reaches them only through the few calls in preload.js.
const {app, BrowserWindow, dialog, ipcMain, powerSaveBlocker, shell} = require('electron');
const fs = require('fs');
const path = require('path');
const {Engine} = require('./engine');
const {Sandbox} = require('./sandbox');

// Everything Afferent saves lives here: %APPDATA%\Afferent on Windows.
app.setName('Afferent');
const DATA = app.getPath('userData');
for (const d of ['experiments', 'steering', 'steering/lab', 'loras', 'models']) {
  fs.mkdirSync(path.join(DATA, d), {recursive: true});
}

const ENGINE_DIR = app.isPackaged
  ? path.join(process.resourcesPath, 'engine')
  : path.join(__dirname, '..', '..', 'engine');
const engine = new Engine(
  app.isPackaged
    ? [
        {kind: 'vulkan', path: path.join(ENGINE_DIR, 'vulkan', 'afferent-engine.exe')},
        {kind: 'cpu', path: path.join(ENGINE_DIR, 'cpu', 'afferent-engine.exe')},
      ]
    : [
        {kind: 'vulkan', path: path.join(ENGINE_DIR, 'build-vulkan', 'afferent-engine.exe')},
        {kind: 'cpu', path: path.join(ENGINE_DIR, 'build', 'afferent-engine.exe')},
      ],
);

/** A path inside the data folder, or an error: the window cannot reach other files. */
function inData(p) {
  const full = path.resolve(DATA, p);
  const rel = path.relative(DATA, full);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`Not in Afferent's folder: ${p}`);
  }
  return full;
}

let win = null;
const send = (channel, payload) => {
  if (win && !win.isDestroyed()) {
    win.webContents.send(channel, payload);
  }
};
engine.on('status', s => send('engine:status', s));
engine.on('progress', p => send('engine:progress', p));
engine.on('token', t => send('engine:token', t));
engine.on('crash', c => send('engine:crash', c));
const sandbox = new Sandbox(send);

function createWindow() {
  win = new BrowserWindow({
    width: 1200,
    height: 820,
    minWidth: 720,
    minHeight: 520,
    title: 'Afferent',
    backgroundColor: '#ffffff',
    autoHideMenuBar: true,
    icon: path.join(__dirname, '..', 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  // Afferent is offline: the window may load only its own files.
  win.webContents.session.webRequest.onBeforeRequest((details, cb) => {
    cb({cancel: !/^(file|devtools|data|blob):/.test(details.url)});
  });
  win.webContents.setWindowOpenHandler(() => ({action: 'deny'}));
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  if (process.env.AFFERENT_SHOT) {
    selfShot(win, process.env.AFFERENT_SHOT);
  }
}

// For checking the app without a person at the screen: AFFERENT_SHOT=<file.png> saves a
// picture of the window, its text and any errors, then quits. AFFERENT_SCRIPT may hold
// JavaScript to run in the window first (e.g. to press a button).
function selfShot(w, file) {
  const errors = [];
  w.webContents.on('console-message', (_e, level, message) => {
    if (level >= 2) errors.push(message);
  });
  w.webContents.on('did-finish-load', async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    await wait(Number(process.env.AFFERENT_WAIT || 2500));
    if (process.env.AFFERENT_SCRIPT) {
      try {
        await w.webContents.executeJavaScript(process.env.AFFERENT_SCRIPT, true);
      } catch (e) {
        errors.push(`script: ${e.message}`);
      }
      await wait(Number(process.env.AFFERENT_WAIT2 || 2000));
    }
    const img = await w.webContents.capturePage();
    fs.writeFileSync(file, img.toPNG());
    const text = await w.webContents.executeJavaScript('document.body.innerText');
    fs.writeFileSync(file.replace(/\.png$/, '.txt'), `${text}\n\n--- errors ---\n${errors.join('\n')}`);
    app.quit();
  });
}

const handle = (channel, fn) =>
  ipcMain.handle(channel, async (_e, ...args) => {
    try {
      return {ok: true, value: await fn(...args)};
    } catch (e) {
      return {ok: false, error: e.message};
    }
  });

// --- engine ---------------------------------------------------------------
handle('engine:call', async (op, p, tag) => {
  const r = engine.request(op, p);
  send('engine:started', {id: r.id, op, tag});
  const value = await r.promise;
  if (op === 'load') {
    engine.loaded = {path: p.model, info: value, settings: p};
    send('engine:status', engine.status());
  } else if (op === 'unload') {
    engine.loaded = null;
    send('engine:status', engine.status());
  }
  return value;
});
handle('engine:stop', () => engine.stop());
handle('engine:status', () => engine.status());

// --- code sandbox ------------------------------------------------------------
handle('sandbox:run', (source, vars, timeMs, memoryMb) => sandbox.run(source, vars, timeMs, memoryMb));
handle('sandbox:reply', (id, value, isError) => sandbox.reply(id, value, isError));
handle('sandbox:abort', () => sandbox.abort());

// --- files, only inside the data folder ------------------------------------
// Files the person picked in a dialog may be read or copied in, and nothing else outside.
const picked = new Set();
handle('files:dataDir', () => DATA);
handle('files:exists', p => fs.existsSync(inData(p)));
handle('files:read', p => fs.readFileSync(picked.has(p) ? p : inData(p), 'utf8'));
handle('files:write', (p, text) => {
  fs.mkdirSync(path.dirname(inData(p)), {recursive: true});
  fs.writeFileSync(inData(p), text, 'utf8');
});
handle('files:append', (p, text) => {
  fs.mkdirSync(path.dirname(inData(p)), {recursive: true});
  fs.appendFileSync(inData(p), text, 'utf8');
});
handle('files:list', p =>
  fs.readdirSync(inData(p), {withFileTypes: true}).map(d => ({name: d.name, file: d.isFile()})),
);
handle('files:remove', p => fs.rmSync(inData(p), {force: true}));
handle('files:mkdir', p => fs.mkdirSync(inData(p), {recursive: true}));
handle('files:showFolder', p => shell.openPath(inData(p ?? '.')));

ipcMain.on('files:dataDirSync', e => {
  e.returnValue = DATA;
});
handle('files:copyIn', (from, to) => {
  if (!picked.has(from)) {
    throw new Error('Only a file chosen in a dialog can be copied in');
  }
  fs.mkdirSync(path.dirname(inData(to)), {recursive: true});
  fs.copyFileSync(from, inData(to));
});
handle('files:size', p => fs.statSync(picked.has(p) ? p : inData(p)).size);

// --- dialogs ---------------------------------------------------------------
handle('dialog:pickModel', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Choose a model',
    filters: [{name: 'GGUF models', extensions: ['gguf']}],
    properties: ['openFile'],
  });
  if (r.canceled || !r.filePaths[0]) {
    return null;
  }
  const p = r.filePaths[0];
  picked.add(p);
  return {path: p, name: path.basename(p), size: fs.statSync(p).size};
});
handle('dialog:pickFile', async (title, extensions) => {
  const r = await dialog.showOpenDialog(win, {
    title,
    filters: extensions?.length ? [{name: extensions.join(', '), extensions}] : [],
    properties: ['openFile'],
  });
  if (r.canceled || !r.filePaths[0]) {
    return null;
  }
  const p = r.filePaths[0];
  picked.add(p);
  return {path: p, name: path.basename(p), size: fs.statSync(p).size, text: /\.(json|txt|csv|jsonl)$/i.test(p) ? fs.readFileSync(p, 'utf8') : undefined};
});
handle('dialog:saveText', async (name, text) => {
  const r = await dialog.showSaveDialog(win, {defaultPath: name});
  if (r.canceled || !r.filePath) {
    return null;
  }
  fs.writeFileSync(r.filePath, text, 'utf8');
  return r.filePath;
});
let awake = null;
handle('power:keepAwake', on => {
  if (on && awake === null) {
    awake = powerSaveBlocker.start('prevent-app-suspension');
  } else if (!on && awake !== null) {
    powerSaveBlocker.stop(awake);
    awake = null;
  }
});
handle('dialog:fileInfo', p => {
  const s = fs.statSync(p);
  return {path: p, name: path.basename(p), size: s.size};
});

app.whenReady().then(() => {
  engine.start();
  createWindow();
});
app.on('window-all-closed', () => {
  engine.close();
  sandbox.abort();
  app.quit();
});
