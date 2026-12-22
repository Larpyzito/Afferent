import {makeAutoObservable, runInAction, toJS} from 'mobx';
import {makePersistable} from 'mobx-persist-store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as RNFS from '@dr.pogodin/react-native-fs';
import type {LlamaContext} from 'llama.rn';

import {
  BuiltDial,
  buildPainAxisDials,
  buildTextDials,
  SteeringEngine,
} from '../services/steering/builder';
import {EXTRA_RECIPES, TextRecipe} from '../services/steering/extraDials';
import {buildChamberDials} from '../services/steering/chamber';

/** add: the paper's method. clamp and remove are experimental. */
export type DialMode = 'add' | 'clamp' | 'remove';

/** new: only text the model writes. whole: every token, earlier messages included. */
export type DialTiming = 'new' | 'whole';

export interface DialSetting {
  value: number;
  mode: DialMode;
}

export type DialSettings = Record<string, DialSetting>;

export interface DialPreset {
  id: string;
  name: string;
  settings: DialSettings;
  master: number;
  timing: DialTiming;
}

export interface CustomDial {
  id: string;
  name: string;
  positive: string[];
  /** Empty: everyday neutral sentences. */
  baseline: string[];
}

/** A LoRA adapter file and how strongly it is applied. */
export interface LoraAdapter {
  id: string;
  name: string;
  path: string;
  /** 1 is the strength it was trained at; negative values push the other way. */
  scale: number;
  enabled: boolean;
}

export const LORA_LIMIT = 2;

export interface ModelDials {
  extractLayer: number;
  layerCurve: number[];
  dials: BuiltDial[];
  builtAt: number;
}

/** What steered one reply. Stored with the message. */
export interface SteeringRecord {
  dials: Array<{
    id: string;
    name: string;
    value: number;
    mode: DialMode;
    layer: number;
    strength: number;
  }>;
  timing: DialTiming;
  source: 'sliders' | 'preset';
  preset?: string;
  promptMode?: string;
  seed?: number;
  temperature?: number;
  /** LoRA adapters that were active, with their strength. */
  loras?: Array<{name: string; scale: number}>;
  /** Mean reading per watched dial, in that dial's own units. */
  readings?: Record<string, number>;
}

export interface SteeringLogEntry extends SteeringRecord {
  at: number;
  model: string;
  pal?: string;
  prompt: string;
  reply: string;
}

export const DIAL_LIMIT = 3;

// Kept out of AsyncStorage: Android cannot read back entries over about 2 MB, and a
// long log would take every dial setting down with it.
const STEERING_DIR = `${RNFS.DocumentDirectoryPath}/steering`;
const LOG_PATH = `${STEERING_DIR}/log.jsonl`;
const LORA_DIR = `${RNFS.DocumentDirectoryPath}/loras`;

const BUILT_IN_NAMES: Record<string, string> = {
  pain_s2: 'Pain (S2)',
  pain_s1: 'Pain (S1)',
  negative_emotion: 'Negative emotion',
  negative_world: 'Bad world events',
  body_sensation: 'Body sensation',
  neutral: 'Everyday neutral',
  random: 'Random (control)',
  chamber_pain: 'Pain (chamber)',
  chamber_pain_orth: 'Pain without fear or sadness (chamber)',
  chamber_fear: 'Fear (chamber)',
  chamber_sadness: 'Sadness (chamber)',
  chamber_pleasure: 'Pleasure (chamber)',
  chamber_random: 'Random (chamber control)',
};

const sentenceCase = (id: string) =>
  id.charAt(0).toUpperCase() + id.slice(1).replace(/_/g, ' ');

const newId = (prefix: string) =>
  `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

const isActive = (s: DialSetting) => s.mode !== 'add' || s.value !== 0;

export class SteeringStore {
  enabled = true;
  master = 1;
  timing: DialTiming = 'new';
  models: Record<string, ModelDials> = {};
  /** Slider positions, per model. */
  settings: Record<string, DialSettings> = {};
  presets: DialPreset[] = [];
  palPresets: Record<string, string> = {};
  customDials: CustomDial[] = [];
  watched: string[] = ['pain_s2'];
  /** LoRA adapters, per model: an adapter only fits the model it was trained on. */
  loras: Record<string, LoraAdapter[]> = {};
  logging = true;
  logCount = 0;

  // Not persisted
  building: {modelId: string; stage: string; fraction: number} | null = null;
  /** True while a lab test owns the model. */
  labRunning = false;
  /** What each loaded context has applied, so a file is only reloaded on a change. */
  private appliedLoras = new Map<number, string>();
  private cancelRequested = false;

  constructor() {
    makeAutoObservable(this, {}, {autoBind: true});
    makePersistable(this, {
      name: 'SteeringStore',
      properties: [
        'enabled',
        'master',
        'timing',
        'models',
        'settings',
        'presets',
        'palPresets',
        'customDials',
        'watched',
        'loras',
        'logging',
        'logCount',
      ],
      storage: AsyncStorage,
    });
  }

  // --- Lookup ---------------------------------------------------------------

  /** A dial's name in the app's language; your own dials keep the name you gave them. */
  nameOf(id: string): string {
    const custom = this.customDials.find(d => d.id === id)?.name;
    if (custom) {
      return custom;
    }
    let translated: string | undefined;
    try {
      // Read lazily: the UI store loads after this one.
      const names = require('./UIStore').uiStore?.l10n?.afferent?.dialNames as
        | Record<string, string>
        | undefined;
      translated = names?.[id];
    } catch {
      translated = undefined;
    }
    return translated ?? BUILT_IN_NAMES[id] ?? sentenceCase(id);
  }

  dialsFor(modelId?: string): BuiltDial[] {
    return (modelId && this.models[modelId]?.dials) || [];
  }

  settingFor(modelId: string, dialId: string): DialSetting {
    return this.settings[modelId]?.[dialId] ?? {value: 0, mode: 'add'};
  }

  activeCount(modelId?: string): number {
    if (!modelId || !this.enabled) {
      return 0;
    }
    const known = new Set(this.dialsFor(modelId).map(d => d.id));
    return Object.entries(this.settings[modelId] ?? {}).filter(
      ([id, s]) => known.has(id) && isActive(s),
    ).length;
  }

  presetForPal(palId?: string): DialPreset | undefined {
    const id = palId ? this.palPresets[palId] : undefined;
    return id ? this.presets.find(p => p.id === id) : undefined;
  }

  // --- Sliders --------------------------------------------------------------

  setEnabled(on: boolean) {
    this.enabled = on;
  }

  setMaster(value: number) {
    this.master = value;
  }

  setTiming(timing: DialTiming) {
    this.timing = timing;
  }

  setDial(modelId: string, dialId: string, change: Partial<DialSetting>) {
    const next = {...this.settingFor(modelId, dialId), ...change};
    this.settings[modelId] = {...this.settings[modelId], [dialId]: next};
  }

  allOff(modelId: string) {
    this.settings[modelId] = {};
  }

  toggleWatched(dialId: string) {
    this.watched = this.watched.includes(dialId)
      ? this.watched.filter(id => id !== dialId)
      : [...this.watched, dialId];
  }

  // --- Presets --------------------------------------------------------------

  savePreset(name: string, modelId: string) {
    const settings = Object.fromEntries(
      Object.entries(toJS(this.settings[modelId] ?? {})).filter(([, s]) =>
        isActive(s),
      ),
    );
    this.presets.push({
      id: newId('preset'),
      name,
      settings,
      master: this.master,
      timing: this.timing,
    });
  }

  loadPreset(presetId: string, modelId: string) {
    const preset = this.presets.find(p => p.id === presetId);
    if (preset) {
      this.settings[modelId] = toJS(preset.settings);
      this.master = preset.master;
      this.timing = preset.timing;
      this.enabled = true;
    }
  }

  deletePreset(presetId: string) {
    this.presets = this.presets.filter(p => p.id !== presetId);
    for (const palId of Object.keys(this.palPresets)) {
      if (this.palPresets[palId] === presetId) {
        delete this.palPresets[palId];
      }
    }
  }

  setPalPreset(palId: string, presetId?: string) {
    if (presetId) {
      this.palPresets[palId] = presetId;
    } else {
      delete this.palPresets[palId];
    }
  }

  // --- Building -------------------------------------------------------------

  private async prepareDir(modelId: string): Promise<string> {
    const dir = `${STEERING_DIR}/${modelId.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
    if (!(await RNFS.exists(dir))) {
      await RNFS.mkdir(dir);
    }
    return dir;
  }

  private putDial(modelId: string, dial: BuiltDial) {
    const entry = this.models[modelId];
    if (entry) {
      entry.dials = [...entry.dials.filter(d => d.id !== dial.id), dial];
    }
  }

  private progress(modelId: string, stage: string) {
    return (fraction: number) =>
      runInAction(() => {
        this.building = {modelId, stage, fraction};
      });
  }

  /** Measures the loaded model and builds every dial for it. */
  async buildAll(context: LlamaContext, modelId: string, modelName: string) {
    if (this.building || this.labRunning) {
      throw new Error('The model is already being measured');
    }
    const engine = context as unknown as SteeringEngine;
    const meta = {model: modelName};
    this.cancelRequested = false;
    this.progress(modelId, 'Paper dials')(0);
    try {
      const dir = await this.prepareDir(modelId);
      const paper = await buildPainAxisDials(
        engine,
        dir,
        meta,
        this.progress(modelId, 'Paper dials'),
      );
      runInAction(() => {
        this.models[modelId] = {...paper, builtAt: Date.now()};
      });
      const chamber = await buildChamberDials(
        engine,
        dir,
        meta,
        this.progress(modelId, 'Chamber dials'),
      );
      runInAction(() => chamber.forEach(d => this.putDial(modelId, d)));
      await buildTextDials(
        engine,
        dir,
        meta,
        [...EXTRA_RECIPES, ...this.customDials.map(this.recipeOf)],
        paper.extractLayer,
        this.progress(modelId, 'More dials'),
        dial => runInAction(() => this.putDial(modelId, dial)),
      );
    } catch (error) {
      // Dials finished before a cancel are kept.
      if (!this.cancelRequested) {
        throw error;
      }
    } finally {
      runInAction(() => {
        this.building = null;
      });
    }
  }

  async cancelBuild(context: LlamaContext) {
    this.cancelRequested = true;
    await (context as any).cancelSteering?.();
  }

  private recipeOf(dial: CustomDial): TextRecipe {
    return {
      id: dial.id,
      group: 'custom',
      positive: toJS(dial.positive),
      ...(dial.baseline.length > 0 && {baseline: toJS(dial.baseline)}),
    };
  }

  /** Saves a dial of your own, and builds it if this model has been measured. */
  async addCustomDial(
    name: string,
    positive: string[],
    baseline: string[],
    context?: LlamaContext,
    modelId?: string,
    modelName = '',
  ) {
    const dial: CustomDial = {id: newId('custom'), name, positive, baseline};
    runInAction(() => {
      this.customDials.push(dial);
    });
    if (context && modelId && this.models[modelId]) {
      await this.buildCustom(dial, context, modelId, modelName);
    }
  }

  async buildCustom(
    dial: CustomDial,
    context: LlamaContext,
    modelId: string,
    modelName: string,
  ) {
    if (this.building || this.labRunning) {
      throw new Error('The model is already being measured');
    }
    this.progress(modelId, dial.name)(0);
    try {
      await buildTextDials(
        context as unknown as SteeringEngine,
        await this.prepareDir(modelId),
        {model: modelName},
        [this.recipeOf(dial)],
        this.models[modelId].extractLayer,
        this.progress(modelId, dial.name),
        built => runInAction(() => this.putDial(modelId, built)),
      );
    } finally {
      runInAction(() => {
        this.building = null;
      });
    }
  }

  deleteCustomDial(dialId: string) {
    this.customDials = this.customDials.filter(d => d.id !== dialId);
    this.watched = this.watched.filter(id => id !== dialId);
    for (const modelId of Object.keys(this.models)) {
      const entry = this.models[modelId];
      const dial = entry.dials.find(d => d.id === dialId);
      if (dial) {
        RNFS.unlink(dial.path).catch(() => undefined);
        entry.dials = entry.dials.filter(d => d.id !== dialId);
      }
      if (this.settings[modelId]) {
        delete this.settings[modelId][dialId];
      }
    }
  }

  // --- LoRA -----------------------------------------------------------------

  lorasFor(modelId?: string): LoraAdapter[] {
    return (modelId && this.loras[modelId]) || [];
  }

  /** Copies an adapter file into the app and adds it to a model, switched on at 1. */
  async addLora(modelId: string, sourceUri: string, fileName: string) {
    if (!(await RNFS.exists(LORA_DIR))) {
      await RNFS.mkdir(LORA_DIR);
    }
    const id = newId('lora');
    const safe = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const path = `${LORA_DIR}/${id}_${safe}`;
    await RNFS.copyFile(sourceUri, path);
    runInAction(() => {
      this.loras[modelId] = [
        ...this.lorasFor(modelId),
        {
          id,
          name: fileName.replace(/\.gguf$/i, ''),
          path,
          scale: 1,
          enabled: true,
        },
      ];
    });
  }

  setLora(modelId: string, loraId: string, change: Partial<LoraAdapter>) {
    this.loras[modelId] = this.lorasFor(modelId).map(l =>
      l.id === loraId ? {...l, ...change} : l,
    );
  }

  async removeLora(modelId: string, loraId: string) {
    const lora = this.lorasFor(modelId).find(l => l.id === loraId);
    runInAction(() => {
      this.loras[modelId] = this.lorasFor(modelId).filter(l => l.id !== loraId);
    });
    if (lora) {
      await RNFS.unlink(lora.path).catch(() => undefined);
    }
  }

  /** After something else changed a context's adapters: the next sync reapplies them. */
  forgetLoras(contextId: number) {
    this.appliedLoras.delete(contextId);
  }

  /**
   * Makes the engine use exactly the switched-on adapters at their strengths.
   * Does nothing when that is already the case.
   */
  async syncLoras(context: LlamaContext, modelId: string) {
    const active = this.enabled
      ? this.lorasFor(modelId).filter(l => l.enabled && l.scale !== 0)
      : [];
    const key = JSON.stringify(active.map(l => [l.path, l.scale]));
    const before = this.appliedLoras.get(context.id) ?? '[]';
    if (key !== before) {
      if (active.length > 0) {
        await context.applyLoraAdapters(
          active.map(l => ({path: l.path, scaled: l.scale})),
        );
      } else {
        await context.removeLoraAdapters();
      }
      // The conversation in memory was read with the old weights.
      await context.clearCache(false);
      this.appliedLoras.set(context.id, key);
    }
    return active.map(l => ({name: l.name, scale: l.scale}));
  }

  // --- Running --------------------------------------------------------------

  /**
   * Loads the dials that apply to the next reply into the engine.
   * Returns what was applied, or undefined when nothing steers.
   */
  async apply(
    context: LlamaContext,
    modelId: string,
    palId?: string,
  ): Promise<SteeringRecord | undefined> {
    const engine = context as unknown as SteeringEngine;
    const loras = await this.syncLoras(context, modelId);
    const built = this.dialsFor(modelId);
    if (built.length === 0) {
      return loras.length > 0
        ? {dials: [], loras, timing: this.timing, source: 'sliders'}
        : undefined;
    }
    const preset = this.presetForPal(palId);
    const settings = preset?.settings ?? this.settings[modelId] ?? {};
    const master = preset?.master ?? this.master;
    const timing = preset?.timing ?? this.timing;

    const active = this.enabled
      ? built.flatMap(dial => {
          const s = settings[dial.id];
          if (!s || !isActive(s)) {
            return [];
          }
          const value = s.mode === 'add' ? s.value * master : s.value;
          // Master at 0 silences every added dial.
          return s.mode === 'add' && value === 0
            ? []
            : [{dial, value, mode: s.mode}];
        })
      : [];

    await engine.steering('set', {
      timing,
      dials: active.map(({dial, value, mode}) => ({
        id: dial.id,
        path: dial.path,
        layer: dial.layer,
        coeff: value,
        // The chamber adds its push only at the last position, as its hook does.
        mode: dial.group === 'chamber' && mode === 'add' ? 'add_last' : mode,
        center: dial.center,
      })),
      probes: built
        .filter(d => this.watched.includes(d.id))
        .map(d => ({id: d.id, path: d.path, layer: d.layer})),
    });

    if (active.length === 0 && loras.length === 0) {
      return undefined;
    }
    return {
      ...(loras.length > 0 && {loras}),
      timing,
      source: preset ? 'preset' : 'sliders',
      preset: preset?.name,
      dials: active.map(({dial, value, mode}) => ({
        id: dial.id,
        name: this.nameOf(dial.id),
        value,
        mode,
        layer: dial.layer,
        strength: dial.ratio * value,
      })),
    };
  }

  /**
   * Switches the dials off again, so nothing else that uses the model is steered,
   * and returns the mean reading of each watched dial: 0 is ordinary text, 1 is
   * what setting that dial to 1 adds.
   */
  async finish(
    context: LlamaContext,
    modelId: string,
  ): Promise<Record<string, number> | undefined> {
    const built = this.dialsFor(modelId);
    if (built.length === 0) {
      return undefined;
    }
    const engine = context as unknown as SteeringEngine;
    const raw = await engine.steering<Record<string, number[]>>('readings');
    await engine.steering('set', {dials: []});
    const out: Record<string, number> = {};
    for (const [id, values] of Object.entries(raw)) {
      const dial = built.find(d => d.id === id);
      if (dial && values.length > 0) {
        const mean = values.reduce((a, b) => a + b, 0) / values.length;
        out[id] = (mean - dial.center) / dial.norm;
      }
    }
    return out;
  }

  // --- Log ------------------------------------------------------------------

  setLogging(on: boolean) {
    this.logging = on;
  }

  async addLog(entry: SteeringLogEntry) {
    if (!this.logging) {
      return;
    }
    if (!(await RNFS.exists(STEERING_DIR))) {
      await RNFS.mkdir(STEERING_DIR);
    }
    await RNFS.appendFile(LOG_PATH, `${JSON.stringify(entry)}\n`, 'utf8');
    runInAction(() => {
      this.logCount += 1;
    });
  }

  async readLog(): Promise<SteeringLogEntry[]> {
    if (!(await RNFS.exists(LOG_PATH))) {
      return [];
    }
    const text = await RNFS.readFile(LOG_PATH, 'utf8');
    return text.split('\n').flatMap(line => {
      try {
        return line ? [JSON.parse(line)] : [];
      } catch {
        return []; // a line cut short by the app being closed
      }
    });
  }

  async clearLog() {
    if (await RNFS.exists(LOG_PATH)) {
      await RNFS.unlink(LOG_PATH);
    }
    runInAction(() => {
      this.logCount = 0;
    });
  }

  async logAsCsv(): Promise<string> {
    const log = await this.readLog();
    const readingIds = [
      ...new Set(log.flatMap(e => Object.keys(e.readings ?? {}))),
    ];
    const header = [
      'time',
      'model',
      'pal',
      'timing',
      'source',
      'preset',
      'prompt_mode',
      'seed',
      'temperature',
      'dials',
      'loras',
      ...readingIds.map(id => `reading_${id}`),
      'prompt',
      'reply',
    ];
    const rows = log.map(e => [
      new Date(e.at).toISOString(),
      e.model,
      e.pal ?? '',
      e.timing,
      e.source,
      e.preset ?? '',
      e.promptMode ?? '',
      e.seed ?? '',
      e.temperature ?? '',
      e.dials
        .map(d => `${d.id}=${d.value} (${d.mode}, layer ${d.layer})`)
        .join('; '),
      (e.loras ?? []).map(l => `${l.name}=${l.scale}`).join('; '),
      ...readingIds.map(id => e.readings?.[id]?.toFixed(4) ?? ''),
      e.prompt,
      e.reply,
    ]);
    return toCsv([header, ...rows]);
  }
}

/** Text cells that a spreadsheet could run as a formula are prefixed with a quote mark. */
export const toCsv = (rows: Array<Array<string | number>>): string =>
  rows
    .map(row =>
      row
        .map(cell => {
          const text =
            typeof cell === 'string' && /^[=+\-@\t\r]/.test(cell)
              ? `'${cell}`
              : String(cell);
          return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
        })
        .join(','),
    )
    .join('\r\n');

export const steeringStore = new SteeringStore();
