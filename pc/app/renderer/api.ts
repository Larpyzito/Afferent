/** What the window can ask of the rest of the computer (see main/preload.js). */
export interface ModelInfo {
  description: string;
  n_layer: number;
  n_embd: number;
  n_ctx: number;
  n_params: number;
  size: number;
  has_chat_template: boolean;
}
export interface EngineStatus {
  running: boolean;
  exe: 'vulkan' | 'cpu' | null;
  loaded: {path: string; info: ModelInfo; settings: Record<string, unknown>} | null;
  restarts: number;
}
export interface Device {
  name: string;
  description: string;
  type: 'cpu' | 'gpu' | 'integrated' | 'other';
  memory_free: number;
  memory_total: number;
}
type Off = () => void;
interface Afferent {
  engine: {
    call<T = any>(op: string, p?: object, tag?: string): Promise<T>;
    stop(): Promise<void>;
    status(): Promise<EngineStatus>;
    onStatus(fn: (s: EngineStatus) => void): Off;
    onStarted(fn: (s: {id: number; op: string; tag?: string}) => void): Off;
    onProgress(fn: (p: {id: number; done: number; total: number}) => void): Off;
    onToken(fn: (t: {id: number; text: string}) => void): Off;
    onCrash(fn: (c: {code: number; reason: string; log: string}) => void): Off;
  };
  files: {
    dataDir(): Promise<string>;
    dataDirSync(): string;
    copyIn(from: string, to: string): Promise<void>;
    size(p: string): Promise<number>;
    exists(p: string): Promise<boolean>;
    read(p: string): Promise<string>;
    write(p: string, text: string): Promise<void>;
    append(p: string, text: string): Promise<void>;
    list(p: string): Promise<Array<{name: string; file: boolean}>>;
    remove(p: string): Promise<void>;
    mkdir(p: string): Promise<void>;
    showFolder(p?: string): Promise<void>;
  };
  dialog: {
    pickModel(): Promise<{path: string; name: string; size: number} | null>;
    fileInfo(p: string): Promise<{path: string; name: string; size: number}>;
    pickFile(title: string, extensions?: string[]): Promise<{path: string; name: string; size: number; text?: string} | null>;
    saveText(name: string, text: string): Promise<string | null>;
  };
  power: {keepAwake(on: boolean): Promise<void>};
  sandbox: {
    run(source: string, vars: string, timeMs: number, memoryMb: number): Promise<string>;
    reply(id: number, value: string, isError: boolean): Promise<void>;
    abort(): Promise<void>;
    onCall(fn: (c: {id: number; name: string; args: string}) => void): Off;
  };
}
export const afferent = (window as unknown as {afferent: Afferent}).afferent;

export const gb = (bytes: number) => `${(bytes / 1024 ** 3).toFixed(1)} GB`;
