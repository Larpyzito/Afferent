/** Stand-ins for the stores added on top of upstream PocketPal. */
export const mockUserStore = {
  userName: '',
  userDescription: '',
  userAvatar: undefined,
  primaryPrompt: '',
  buddyName: '',
  showMessageTimestamp: true,
  showThinkingOption: true,
  hiddenPromptMode: 'clean' as 'full' | 'clean',
  palHiddenPromptModes: {},
  // Clean keeps upstream's system prompt tests meaningful.
  resolveHiddenPromptMode: jest.fn(() => mockUserStore.hiddenPromptMode),
  setHiddenPromptMode: jest.fn(),
  setPalHiddenPromptMode: jest.fn(),
};

export const mockAutonomyStore = {
  enabled: false,
  idleTimerEnabled: false,
  idleIntervalRange: [5, 60],
  worryModeEnabled: false,
  progressiveWorryEnabled: false,
  proactivePrompt: '',
};

export const mockKnowledgeStore = {
  getKnowledge: jest.fn((): any[] => []),
  loadKnowledgeForModel: jest.fn(),
};

export const mockSteeringStore = {
  enabled: true,
  building: null as any,
  labRunning: false,
  presets: [],
  models: {},
  customDials: [],
  dialsFor: jest.fn((): any[] => []),
  lorasFor: jest.fn((): any[] => []),
  syncLoras: jest.fn().mockResolvedValue([]),
  forgetLoras: jest.fn(),
  activeCount: jest.fn(() => 0),
  presetForPal: jest.fn(),
  nameOf: jest.fn((id: string) => id),
  apply: jest.fn().mockResolvedValue(undefined),
  finish: jest.fn().mockResolvedValue(undefined),
  addLog: jest.fn().mockResolvedValue(undefined),
};

const builtInExperiments = () =>
  require('../../src/services/experiments/templates').BUILT_IN_EXPERIMENTS;

export const mockExperimentStore = {
  mine: [] as any[],
  inputs: {} as Record<string, any>,
  loaded: true,
  get all(): any[] {
    return [...builtInExperiments(), ...mockExperimentStore.mine];
  },
  find: jest.fn((id?: string) =>
    mockExperimentStore.all.find(e => e.id === id),
  ),
  load: jest.fn().mockResolvedValue(undefined),
  save: jest.fn().mockResolvedValue([]),
  remove: jest.fn().mockResolvedValue(undefined),
  copy: jest.fn(async (exp: any) => {
    const copy = {...exp, id: `copy_${exp.id}`, builtIn: false, family: 'mine'};
    mockExperimentStore.mine.push(copy);
    return copy;
  }),
  create: jest.fn(),
  importText: jest.fn(),
  exportText: jest.fn((exp: any) => JSON.stringify(exp)),
  inputsFor: jest.fn((exp: any) =>
    Object.fromEntries((exp.inputs ?? []).map((i: any) => [i.name, i.value])),
  ),
  setInput: jest.fn(),
};
