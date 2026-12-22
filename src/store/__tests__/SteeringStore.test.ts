import {SteeringStore, toCsv} from '../SteeringStore';

const dial = (id: string) => ({
  id,
  group: 'paper' as const,
  path: `/d/${id}.gguf`,
  extractLayer: 20,
  layer: 13,
  norm: 10,
  ratio: 0.6,
  quality: 0.9,
  center: 5,
});

const setup = () => {
  const store = new SteeringStore();
  store.models = {
    m: {
      extractLayer: 20,
      layerCurve: [],
      builtAt: 1,
      dials: [dial('pain_s2'), dial('joy')],
    },
  };
  const lora = {
    applyLoraAdapters: jest.fn().mockResolvedValue(undefined),
    removeLoraAdapters: jest.fn().mockResolvedValue(undefined),
    clearCache: jest.fn().mockResolvedValue(undefined),
  };
  const steering = jest.fn(
    async (op: string, _p?: any): Promise<any> =>
      op === 'readings' ? {pain_s2: [15, 25]} : {},
  );
  return {store, steering, lora, context: {id: 1, steering, ...lora} as any};
};

describe('SteeringStore', () => {
  it('applies LoRA strength, reloading only on a change', async () => {
    const {store, lora, context} = setup();
    store.loras = {
      m: [{id: 'a', name: 'Style', path: '/l/a.gguf', scale: 0.5, enabled: true}],
    };
    const record = await store.apply(context, 'm');
    expect(lora.applyLoraAdapters).toHaveBeenCalledWith([
      {path: '/l/a.gguf', scaled: 0.5},
    ]);
    expect(lora.clearCache).toHaveBeenCalledTimes(1);
    expect(record?.loras).toEqual([{name: 'Style', scale: 0.5}]);

    await store.apply(context, 'm');
    expect(lora.applyLoraAdapters).toHaveBeenCalledTimes(1);

    store.setLora('m', 'a', {scale: -1});
    await store.apply(context, 'm');
    expect(lora.applyLoraAdapters).toHaveBeenLastCalledWith([
      {path: '/l/a.gguf', scaled: -1},
    ]);

    store.setLora('m', 'a', {enabled: false});
    expect(await store.apply(context, 'other')).toBeUndefined();
    await store.apply(context, 'm');
    expect(lora.removeLoraAdapters).toHaveBeenCalled();
  });

  it('switches adapters off with the master switch', async () => {
    const {store, lora, context} = setup();
    store.loras = {
      m: [{id: 'a', name: 'Style', path: '/l/a.gguf', scale: 1, enabled: true}],
    };
    await store.apply(context, 'm');
    store.setEnabled(false);
    await store.apply(context, 'm');
    expect(lora.removeLoraAdapters).toHaveBeenCalledTimes(1);
  });

  it('sends nothing to the engine for a model without dials', async () => {
    const {store, steering, context} = setup();
    expect(await store.apply(context, 'other')).toBeUndefined();
    expect(steering).not.toHaveBeenCalled();
  });

  it('applies sliders times master, and leaves dials at 0 out', async () => {
    const {store, steering, context} = setup();
    store.setDial('m', 'pain_s2', {value: 1.5});
    store.setDial('m', 'joy', {value: 0});
    store.setMaster(2);
    store.setTiming('whole');
    const record = await store.apply(context, 'm');
    const params = steering.mock.calls[0][1];
    expect(params.timing).toBe('whole');
    expect(params.dials).toEqual([
      expect.objectContaining({id: 'pain_s2', coeff: 3, layer: 13, mode: 'add'}),
    ]);
    expect(record?.dials[0]).toMatchObject({name: 'Pain (S2)', value: 3});
  });

  it('steers nothing when switched off', async () => {
    const {store, steering, context} = setup();
    store.setDial('m', 'pain_s2', {value: 1});
    store.setEnabled(false);
    expect(await store.apply(context, 'm')).toBeUndefined();
    expect(steering.mock.calls[0][1].dials).toEqual([]);
  });

  it('lets a pal preset win over the sliders', async () => {
    const {store, steering, context} = setup();
    store.setDial('m', 'pain_s2', {value: 2});
    store.savePreset('Hurt', 'm');
    store.setPalPreset('pal', store.presets[0].id);
    store.allOff('m');
    store.setDial('m', 'joy', {value: 1});
    const record = await store.apply(context, 'm', 'pal');
    expect(steering.mock.calls[0][1].dials.map((d: any) => d.id)).toEqual([
      'pain_s2',
    ]);
    expect(record).toMatchObject({source: 'preset', preset: 'Hurt'});
    store.deletePreset(store.presets[0].id);
    expect(store.presetForPal('pal')).toBeUndefined();
  });

  it('reads in dial units and always switches the dials off afterwards', async () => {
    const {store, steering, context} = setup();
    // mean 20, ordinary text at 5, dial strength 10
    expect(await store.finish(context, 'm')).toEqual({pain_s2: 1.5});
    expect(steering).toHaveBeenLastCalledWith('set', {dials: []});
  });

  it('refuses two measurements at once', async () => {
    const {store, context} = setup();
    store.building = {modelId: 'm', stage: '', fraction: 0};
    await expect(store.buildAll(context, 'm', 'M')).rejects.toThrow('already');
  });

  it('writes CSV that spreadsheets read as text', () => {
    expect(toCsv([['a,b', 'say "hi"', '=1+1', -2]])).toBe(
      '"a,b","say ""hi""",\'=1+1,-2',
    );
  });
});
