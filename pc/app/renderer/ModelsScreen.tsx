import React, {useCallback, useEffect, useRef, useState} from 'react';
import {ActivityIndicator, ScrollView, StyleSheet, View} from 'react-native';
import {
  Banner,
  Button,
  Card,
  Chip,
  Icon,
  Menu,
  SegmentedButtons,
  Switch,
  Text,
  TextInput,
  useTheme,
} from 'react-native-paper';

import {afferent, Device, EngineStatus, gb} from './api';

interface Settings {
  n_ctx: number;
  /** '' = the dedicated card, 'cpu' = none. */
  device: string;
  /** -1 = all */
  layers: number;
  n_threads: number;
  flash_attn: 'auto' | 'on' | 'off';
  cache: 'f16' | 'q8_0';
}

const DEFAULTS: Settings = {
  n_ctx: 4096,
  device: '',
  layers: -1,
  n_threads: Math.max(1, Math.floor((navigator.hardwareConcurrency || 8) / 2)),
  flash_attn: 'auto',
  cache: 'f16',
};

const STORE = 'models/settings.json';
interface Saved {
  recent: Array<{path: string; name: string; size: number}>;
  byPath: Record<string, Settings>;
}

async function loadSaved(): Promise<Saved> {
  try {
    if (await afferent.files.exists(STORE)) {
      return JSON.parse(await afferent.files.read(STORE));
    }
  } catch {
    // a damaged file starts over
  }
  return {recent: [], byPath: {}};
}

const Field: React.FC<{label: string; help?: string; children: React.ReactNode}> = ({label, help, children}) => {
  const theme = useTheme();
  return (
    <View style={styles.field}>
      <Text variant="labelLarge">{label}</Text>
      <View style={styles.fieldBody}>{children}</View>
      {!!help && (
        <Text variant="bodySmall" style={{color: theme.colors.onSurfaceVariant}}>
          {help}
        </Text>
      )}
    </View>
  );
};

export const ModelsScreen: React.FC = () => {
  const theme = useTheme();
  const [status, setStatus] = useState<EngineStatus | null>(null);
  const [devices, setDevices] = useState<Device[]>([]);
  const [saved, setSaved] = useState<Saved>({recent: [], byPath: {}});
  const [file, setFile] = useState<{path: string; name: string; size: number} | null>(null);
  const [settings, setSettings] = useState<Settings>(DEFAULTS);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [crash, setCrash] = useState<string | null>(null);
  const [deviceMenu, setDeviceMenu] = useState(false);

  useEffect(() => {
    afferent.engine.status().then(setStatus);
    const offs = [
      afferent.engine.onStatus(setStatus),
      afferent.engine.onCrash(c => setCrash(c.reason)),
    ];
    loadSaved().then(s => {
      setSaved(s);
      if (s.recent[0]) {
        setFile(s.recent[0]);
        setSettings({...DEFAULTS, ...s.byPath[s.recent[0].path]});
      }
    });
    return () => offs.forEach(f => f());
  }, []);

  useEffect(() => {
    if (status?.running) {
      afferent.engine
        .call<{devices: Device[]}>('devices')
        .then(r => setDevices(r.devices))
        .catch(() => undefined);
    }
  }, [status?.running, status?.restarts]);

  const cards = devices.filter(d => d.type === 'gpu' || d.type === 'integrated');
  const autoCard = cards.find(d => d.type === 'gpu');
  const chosenCard =
    settings.device === 'cpu' ? null : settings.device ? cards.find(d => d.name === settings.device) : autoCard;

  const remember = async (f: typeof file, s: Settings) => {
    if (!f) {
      return;
    }
    const next: Saved = {
      recent: [f, ...saved.recent.filter(r => r.path !== f.path)].slice(0, 8),
      byPath: {...saved.byPath, [f.path]: s},
    };
    setSaved(next);
    await afferent.files.write(STORE, JSON.stringify(next, null, 2));
  };

  const pick = async () => {
    const f = await afferent.dialog.pickModel();
    if (f) {
      setFile(f);
      setSettings({...DEFAULTS, ...saved.byPath[f.path]});
    }
  };

  const load = async () => {
    if (!file) {
      return;
    }
    setError(null);
    setCrash(null);
    setBusy('Loading the model');
    try {
      const onCard = settings.device !== 'cpu' && !!chosenCard;
      await afferent.engine.call('load', {
        model: file.path,
        n_ctx: settings.n_ctx,
        n_threads: settings.n_threads,
        n_gpu_layers: onCard ? (settings.layers < 0 ? 999 : settings.layers) : 0,
        ...(onCard && settings.device && {device: settings.device}),
        ...(settings.flash_attn !== 'auto' && {flash_attn: settings.flash_attn === 'on'}),
        ...(settings.flash_attn === 'auto' && {flash_attn: 'auto'}),
        cache_type_k: settings.cache,
        cache_type_v: settings.cache,
      });
      await remember(file, settings);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const unload = async () => {
    setBusy('Unloading');
    try {
      await afferent.engine.call('unload');
    } finally {
      setBusy(null);
    }
  };

  const up = (p: Partial<Settings>) => setSettings({...settings, ...p});
  const loaded = status?.loaded;
  const tooBig = !!(file && chosenCard && settings.layers < 0 && file.size > chosenCard.memory_free * 0.92);

  return (
    <ScrollView style={{backgroundColor: theme.colors.surface}} contentContainerStyle={styles.content}>
      <Text variant="headlineSmall">Models</Text>
      <Text variant="bodyMedium" style={[styles.gap, {color: theme.colors.onSurfaceVariant}]}>
        Load a .gguf model from this PC. Everything runs here, offline.
      </Text>

      {crash && (
        <Banner visible icon="alert-circle-outline" actions={[{label: 'OK', onPress: () => setCrash(null)}]} style={styles.gap}>
          {crash}
        </Banner>
      )}

      <Card mode="outlined" style={styles.gap}>
        <Card.Content>
          <View style={styles.row}>
            <Icon source="cube-outline" size={22} color={theme.colors.primary} />
            <Text variant="titleMedium" style={[styles.grow, styles.iconText]}>
              {file ? file.name : 'No model chosen'}
            </Text>
            {file && <Chip compact>{gb(file.size)}</Chip>}
          </View>
          <View style={styles.actions}>
            <Button mode="contained-tonal" icon="folder-open-outline" onPress={pick} disabled={!!busy}>
              Choose a model…
            </Button>
            {saved.recent.length > 1 &&
              saved.recent.slice(0, 4).map(r =>
                r.path === file?.path ? null : (
                  <Chip
                    key={r.path}
                    icon="history"
                    onPress={() => {
                      setFile(r);
                      setSettings({...DEFAULTS, ...saved.byPath[r.path]});
                    }}>
                    {r.name.length > 34 ? `${r.name.slice(0, 32)}…` : r.name}
                  </Chip>
                ),
              )}
          </View>

          {file && (
            <>
              <Field label="Graphics card" help={cards.length === 0 ? 'No graphics card found: the model runs on the CPU.' : undefined}>
                <Menu
                  visible={deviceMenu}
                  onDismiss={() => setDeviceMenu(false)}
                  anchor={
                    <Button mode="outlined" icon="chevron-down" contentStyle={styles.menuButton} onPress={() => setDeviceMenu(true)}>
                      {settings.device === 'cpu'
                        ? 'None: CPU only'
                        : chosenCard
                          ? `${chosenCard.description} (${gb(chosenCard.memory_free)} free)`
                          : 'CPU only'}
                    </Button>
                  }>
                  {cards.map(d => (
                    <Menu.Item
                      key={d.name}
                      leadingIcon={d.type === 'gpu' ? 'expansion-card' : 'chip'}
                      title={`${d.description}${d.type === 'integrated' ? ' (built in)' : ''}`}
                      onPress={() => {
                        up({device: d === autoCard ? '' : d.name});
                        setDeviceMenu(false);
                      }}
                    />
                  ))}
                  <Menu.Item
                    leadingIcon="cpu-64-bit"
                    title="None: CPU only"
                    onPress={() => {
                      up({device: 'cpu'});
                      setDeviceMenu(false);
                    }}
                  />
                </Menu>
              </Field>

              {settings.device !== 'cpu' && chosenCard && (
                <Field
                  label="Layers on the card"
                  help={
                    tooBig
                      ? `This model (${gb(file.size)}) is larger than the card's free memory (${gb(chosenCard.memory_free)}). Put part of it on the card, or use a smaller copy (afferent-quantize).`
                      : 'All is fastest when the model fits in the card\'s memory.'
                  }>
                  <View style={styles.row}>
                    <Switch value={settings.layers < 0} onValueChange={v => up({layers: v ? -1 : 16})} />
                    <Text style={styles.iconText}>All</Text>
                    {settings.layers >= 0 && (
                      <TextInput
                        mode="outlined"
                        dense
                        label="Layers"
                        keyboardType="numeric"
                        value={String(settings.layers)}
                        onChangeText={t => up({layers: Math.max(0, Number(t) || 0)})}
                        style={[styles.small, styles.iconText]}
                      />
                    )}
                  </View>
                </Field>
              )}

              <Field label="Context length" help="How much text the model can hold at once, in tokens. Longer takes more memory.">
                <View style={styles.row}>
                  {[2048, 4096, 8192, 16384, 32768].map(n => (
                    <Chip key={n} selected={settings.n_ctx === n} onPress={() => up({n_ctx: n})} style={styles.chip}>
                      {n >= 1024 ? `${n / 1024}k` : n}
                    </Chip>
                  ))}
                </View>
              </Field>

              <Field label="Flash attention" help="Auto lets the engine decide. A compressed cache needs it on.">
                <SegmentedButtons
                  density="small"
                  value={settings.flash_attn}
                  onValueChange={v => up({flash_attn: v as Settings['flash_attn'], ...(v !== 'on' && {cache: 'f16'})})}
                  buttons={[
                    {value: 'auto', label: 'Auto'},
                    {value: 'on', label: 'On'},
                    {value: 'off', label: 'Off'},
                  ]}
                  style={styles.segmented}
                />
              </Field>

              <Field label="Cache" help="Compressed (q8_0) roughly halves the memory the context takes. Full is f16.">
                <SegmentedButtons
                  density="small"
                  value={settings.cache}
                  onValueChange={v => up({cache: v as Settings['cache']})}
                  buttons={[
                    {value: 'f16', label: 'Full'},
                    {value: 'q8_0', label: 'Compressed', disabled: settings.flash_attn !== 'on'},
                  ]}
                  style={styles.segmented}
                />
              </Field>

              <Field label="CPU threads">
                <TextInput
                  mode="outlined"
                  dense
                  keyboardType="numeric"
                  value={String(settings.n_threads)}
                  onChangeText={t => up({n_threads: Math.max(1, Number(t) || 1)})}
                  style={styles.small}
                />
              </Field>

              {error && (
                <Text variant="bodyMedium" style={[styles.gap, {color: theme.colors.error}]}>
                  {error}
                </Text>
              )}
              <View style={styles.actions}>
                <Button mode="contained" icon="play" onPress={load} disabled={!!busy || !status?.running}>
                  {loaded?.path === file.path ? 'Load again with these settings' : 'Load'}
                </Button>
                {loaded && (
                  <Button mode="outlined" icon="eject-outline" onPress={unload} disabled={!!busy}>
                    Unload
                  </Button>
                )}
              </View>
            </>
          )}
        </Card.Content>
      </Card>

      <LoadedCard status={status} busy={busy} />
      {loaded && <TryCard hasTemplate={loaded.info.has_chat_template} />}
    </ScrollView>
  );
};

const LoadedCard: React.FC<{status: EngineStatus | null; busy: string | null}> = ({status, busy}) => {
  const theme = useTheme();
  const loaded = status?.loaded;
  const s = loaded?.settings as {n_gpu_layers?: number} | undefined;
  return (
    <Card mode="outlined" style={styles.gap}>
      <Card.Content>
        <View style={styles.row}>
          <Icon
            source={loaded ? 'check-circle-outline' : status?.running ? 'circle-outline' : 'alert-circle-outline'}
            size={20}
            color={loaded ? theme.colors.primary : theme.colors.onSurfaceVariant}
          />
          <Text variant="titleSmall" style={[styles.grow, styles.iconText]}>
            {busy ? `${busy}…` : loaded ? 'Loaded' : status?.running ? 'No model loaded' : 'Starting the engine…'}
          </Text>
          {busy && <ActivityIndicator size="small" color={theme.colors.primary} />}
          <Chip compact icon={status?.exe === 'vulkan' ? 'expansion-card' : 'cpu-64-bit'}>
            {status?.exe === 'vulkan' ? 'Graphics card engine' : 'CPU engine'}
          </Chip>
        </View>
        {loaded && (
          <Text variant="bodyMedium" style={styles.gap}>
            {`${loaded.info.description}, ${(loaded.info.n_params / 1e9).toFixed(1)}B parameters, ${loaded.info.n_layer} layers, context ${loaded.info.n_ctx}. ${
              (s?.n_gpu_layers ?? 0) > 0
                ? s!.n_gpu_layers! >= loaded.info.n_layer
                  ? 'All layers on the graphics card.'
                  : `${s!.n_gpu_layers} layers on the graphics card, the rest on the CPU.`
                : 'On the CPU.'
            }`}
          </Text>
        )}
      </Card.Content>
    </Card>
  );
};

const TryCard: React.FC<{hasTemplate: boolean}> = ({hasTemplate}) => {
  const theme = useTheme();
  const [prompt, setPrompt] = useState('Describe the sea in two sentences.');
  const [chat, setChat] = useState(hasTemplate);
  const [reply, setReply] = useState('');
  const [running, setRunning] = useState(false);
  const [speed, setSpeed] = useState<string | null>(null);
  const myId = useRef<number | null>(null);

  useEffect(() => {
    const offs = [
      afferent.engine.onStarted(s => {
        if (s.op === 'completion' && myId.current === -1) {
          myId.current = s.id;
        }
      }),
      afferent.engine.onToken(t => {
        if (t.id === myId.current) {
          setReply(r => r + t.text);
        }
      }),
    ];
    return () => offs.forEach(f => f());
  }, []);

  const go = useCallback(async () => {
    setReply('');
    setSpeed(null);
    setRunning(true);
    myId.current = -1;
    const t0 = performance.now();
    try {
      const r = await afferent.engine.call<{text: string; tokens_predicted: number; tokens_evaluated: number}>('completion', {
        ...(chat ? {messages: [{role: 'user', content: prompt}]} : {prompt}),
        n_predict: 200,
        temperature: 0.7,
        top_k: 40,
        top_p: 0.95,
        min_p: 0.05,
        penalty_repeat: 1.1,
        seed: -1,
        emit_partial_completion: true,
      });
      setReply(r.text);
      const s = (performance.now() - t0) / 1000;
      setSpeed(`${r.tokens_predicted} tokens in ${s.toFixed(1)} s (${(r.tokens_predicted / s).toFixed(1)} a second, including reading ${r.tokens_evaluated} prompt tokens)`);
    } catch (e) {
      setReply(`Error: ${(e as Error).message}`);
    } finally {
      setRunning(false);
      myId.current = null;
    }
  }, [chat, prompt]);

  return (
    <Card mode="outlined" style={styles.gap}>
      <Card.Content>
        <View style={styles.row}>
          <Icon source="creation" size={20} color={theme.colors.primary} />
          <Text variant="titleMedium" style={[styles.grow, styles.iconText]}>
            Try it
          </Text>
          <Text variant="bodySmall">Chat format</Text>
          <Switch value={chat} disabled={!hasTemplate} onValueChange={setChat} style={styles.iconText} />
        </View>
        <TextInput mode="outlined" multiline value={prompt} onChangeText={setPrompt} style={styles.gap} />
        <View style={styles.actions}>
          {running ? (
            <Button icon="stop" onPress={() => afferent.engine.stop()}>
              Stop
            </Button>
          ) : (
            <Button mode="contained-tonal" icon="send" onPress={go} disabled={!prompt.trim()}>
              Write a reply
            </Button>
          )}
        </View>
        {!!reply && (
          <Text variant="bodyLarge" style={[styles.gap, styles.reply, {backgroundColor: theme.colors.surfaceVariant}]}>
            {reply}
          </Text>
        )}
        {speed && (
          <Text variant="bodySmall" style={[styles.gap, {color: theme.colors.onSurfaceVariant}]}>
            {speed}
          </Text>
        )}
      </Card.Content>
    </Card>
  );
};

const styles = StyleSheet.create({
  content: {padding: 24, paddingBottom: 48, maxWidth: 860, width: '100%' as unknown as number, alignSelf: 'center'},
  gap: {marginTop: 12},
  row: {flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6},
  grow: {flex: 1},
  iconText: {marginLeft: 8},
  actions: {flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 16, alignItems: 'center'},
  field: {marginTop: 18},
  fieldBody: {marginTop: 6, marginBottom: 4, alignItems: 'flex-start'},
  menuButton: {flexDirection: 'row-reverse'},
  small: {width: 120},
  chip: {marginRight: 4},
  segmented: {maxWidth: 460},
  reply: {padding: 12, borderRadius: 12},
});
