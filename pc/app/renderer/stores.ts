// The desktop's own small stores, standing in for the phone's model, pal, user and UI stores.
import {makeAutoObservable, runInAction} from 'mobx';

import {afferent, EngineStatus} from './api';
import {desktopContext} from './shims/context';
import type {AvailableLanguage} from '../../../src/locales';

class DesktopModelStore {
  status: EngineStatus | null = null;
  inferencing = false;
  constructor() {
    makeAutoObservable(this);
    afferent.engine.status().then(s => this.setStatus(s));
    afferent.engine.onStatus(s => this.setStatus(s));
  }
  setStatus(s: EngineStatus) {
    this.status = s;
  }
  /** A model's id is its file path: dials and adapters are kept per model file. */
  get activeModel() {
    const l = this.status?.loaded;
    return l ? {id: l.path, name: l.path.split(/[\\/]/).pop()!.replace(/\.gguf$/i, '')} : undefined;
  }
  get activeModelId() {
    return this.activeModel?.id;
  }
  get context() {
    return this.status?.loaded ? desktopContext : undefined;
  }
  disableAutoRelease(_why: string) {}
  enableAutoRelease(_why: string) {}
}

const SETTINGS = 'settings.json';

class DesktopUiStore {
  colorScheme: 'light' | 'dark' = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  language: AvailableLanguage = 'en';
  constructor() {
    makeAutoObservable(this);
    const m = window.matchMedia('(prefers-color-scheme: dark)');
    m.addEventListener('change', () => runInAction(() => (this.colorScheme = m.matches ? 'dark' : 'light')));
    afferent.files
      .exists(SETTINGS)
      .then(async e => {
        if (e) {
          const s = JSON.parse(await afferent.files.read(SETTINGS));
          runInAction(() => {
            if (s.language) {
              this.language = s.language;
            }
          });
        }
      })
      .catch(() => undefined);
  }
  setLanguage(l: AvailableLanguage) {
    this.language = l;
    afferent.files.write(SETTINGS, JSON.stringify({language: l}, null, 2));
  }
}

export const modelStore = new DesktopModelStore();
export const uiStore = new DesktopUiStore();
/** Pals and chat come in a later stage. */
export const palStore = {pals: [] as Array<{id: string; name: string}>};
export const chatSessionStore = {activePalId: undefined as string | undefined};
export const userStore = {
  hiddenPromptMode: 'clean',
  palHiddenPromptModes: {} as Record<string, string>,
  setHiddenPromptMode(_m: string) {},
  setPalHiddenPromptMode(_id: string, _m: string) {},
};

/** Which page the window shows; the phone's navigation calls land here. */
class Nav {
  page: 'models' | 'dials' | 'lab' | 'editor' = 'models';
  params: Record<string, unknown> = {};
  constructor() {
    makeAutoObservable(this);
  }
  go(page: Nav['page'], params: Record<string, unknown> = {}) {
    this.page = page;
    this.params = params;
  }
}
export const nav = new Nav();
