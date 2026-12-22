import React, {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Alert,
  BackHandler,
  Platform,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import {observer} from 'mobx-react';
import {runInAction} from 'mobx';
import {useFocusEffect, useNavigation} from '@react-navigation/native';
import * as RNFS from '@dr.pogodin/react-native-fs';
import {
  Button,
  Card,
  Icon,
  IconButton,
  ProgressBar,
  Text,
  TextInput,
} from 'react-native-paper';

import {useTheme} from '../../hooks';
import {t} from '../../locales';
import {InputSlider, Menu} from '../../components';
import {experimentStore, modelStore, steeringStore, toCsv} from '../../store';
import {L10nContext} from '../../utils';
import {shareTextFile} from '../../utils/exportUtils';
import {activateKeepAwake, deactivateKeepAwake} from '../../utils/keepAwake';
import {ROUTES} from '../../utils/navigationConstants';
import {
  checkExperiment,
  codeOf,
  hasCode,
} from '../../services/experiments/check';
import {DATASETS} from '../../services/experiments/datasets';
import type {Value} from '../../services/experiments/expr';
import {
  readRun,
  resultsPath,
  runOnPhone,
} from '../../services/experiments/host';
import {
  dryRun,
  Progress,
  Row,
  TraceEvent,
} from '../../services/experiments/runner';
import {sandbox} from '../../services/experiments/sandbox';
import {summarize} from '../../services/experiments/summaries';
import {transformRows} from '../../services/experiments/analysis';
import type {Experiment, Input} from '../../services/experiments/types';

import {experimentText} from './labels';
import {Tag} from './Tag';

const TRACE_ICON: Record<TraceEvent['kind'], string> = {
  generate: 'creation',
  choose: 'gesture-tap-button',
  read: 'gauge',
  dials: 'tune-variant',
  lora: 'layers-outline',
  record: 'table-row-plus-after',
  code: 'code-braces',
};

const InputControl: React.FC<{
  input: Input;
  value: Value;
  disabled: boolean;
  text: ReturnType<typeof experimentText>;
  onChange: (v: Value) => void;
}> = observer(({input, value, disabled, text, onChange}) => {
  const theme = useTheme();
  const l10n = useContext(L10nContext);
  const label = text.inputLabel(input);
  const help = text.inputHelp(input);
  const [open, setOpen] = useState(false);
  const model = modelStore.activeModel;
  if (input.kind === 'number') {
    if (input.min !== undefined && input.max !== undefined) {
      return (
        <InputSlider
          label={label}
          labelVariant="labelLarge"
          description={help}
          value={Number(value)}
          min={input.min}
          max={input.max}
          step={input.step ?? 1}
          precision={(input.step ?? 1) < 1 ? 2 : 0}
          disabled={disabled}
          onValueChange={onChange}
        />
      );
    }
    return (
      <TextInput
        mode="outlined"
        label={label}
        keyboardType="numeric"
        value={String(value)}
        disabled={disabled}
        onChangeText={v => onChange(Number(v) || 0)}
        style={styles.gap}
      />
    );
  }
  const options =
    input.kind === 'dial'
      ? steeringStore
          .dialsFor(model?.id)
          .filter(d => !input.group || d.group === input.group)
          .map(d => ({value: d.id, label: steeringStore.nameOf(d.id)}))
      : (input.options ?? []).map(o => ({
          value: o.value,
          label: text.optionLabel(input, o.value, o.label),
        }));
  const current = options.find(o => o.value === value);
  return (
    <View style={styles.gap}>
      <Text variant="labelLarge">{label}</Text>
      <Menu
        visible={open}
        onDismiss={() => setOpen(false)}
        anchor={
          <Button
            mode="outlined"
            icon="chevron-down"
            contentStyle={styles.menuButton}
            disabled={disabled || options.length === 0}
            onPress={() => setOpen(true)}>
            {current?.label ??
              (input.kind === 'dial' && options.length === 0
                ? l10n.afferent.lab.buildDialsFirst
                : String(value))}
          </Button>
        }>
        {options.map(o => (
          <Menu.Item
            key={o.value}
            label={o.label}
            onPress={() => {
              onChange(o.value);
              setOpen(false);
            }}
          />
        ))}
      </Menu>
      {!!help && (
        <Text
          variant="bodySmall"
          style={{color: theme.colors.onSurfaceVariant}}>
          {help}
        </Text>
      )}
    </View>
  );
});

export const RunPanel: React.FC<{
  experiment: Experiment;
  onBack: () => void;
  onOpen: (id: string) => void;
}> = observer(({experiment: exp, onBack, onOpen}) => {
  const theme = useTheme();
  const l10n = useContext(L10nContext);
  const lab = l10n.afferent.lab;
  const text = experimentText(l10n.afferent, exp);
  const navigation = useNavigation<any>();
  const model = modelStore.activeModel;
  const context = modelStore.context;
  const dials = steeringStore.dialsFor(model?.id);
  const builtAt = model ? (steeringStore.models[model.id]?.builtAt ?? 0) : 0;
  const inputs = experimentStore.inputsFor(exp);

  const [progress, setProgress] = useState<Progress | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [startedAt, setStartedAt] = useState<string | null>(null);
  const [preview, setPreview] = useState<{
    calls: number;
    traces: TraceEvent[];
    trials: number;
  } | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [showCode, setShowCode] = useState(false);
  const stop = useRef(false);
  const running = progress !== null;

  const problems = useMemo(() => checkExperiment(exp), [exp]);
  const errors = problems.filter(p => p.level === 'error');
  const code = hasCode(exp);
  const path = model ? resultsPath(model.id, builtAt, exp, inputs) : '';

  // Dials the experiment needs that this model does not have.
  const missing = useMemo(() => {
    const have = new Set(dials.map(d => d.id));
    const wanted = [
      ...(exp.requires ?? []),
      ...(exp.inputs ?? [])
        .filter(i => i.kind === 'dial')
        .map(i => String(inputs[i.name])),
    ];
    return [...new Set(wanted)].filter(id => !have.has(id));
  }, [dials, exp, inputs]);

  const refresh = useCallback(async () => {
    if (!path) {
      setRows([]);
      return;
    }
    const r = await readRun(path);
    setRows(r.rows);
    setStartedAt(r.start?.at ?? null);
  }, [path]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // Only while the Lab is showing: drawer screens stay mounted in the background.
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (!running) {
          onBack();
        }
        return true;
      });
      return () => sub.remove();
    }, [onBack, running]),
  );

  useEffect(
    () => () => {
      stop.current = true;
    },
    [],
  );

  const start = async () => {
    if (!context || !model) {
      return;
    }
    stop.current = false;
    setProgress({stage: lab.starting, done: 0, total: 1, calls: 0});
    runInAction(() => {
      steeringStore.labRunning = true;
    });
    modelStore.disableAutoRelease('lab');
    try {
      activateKeepAwake();
      // Runs start from the model as configured, adapters included.
      await steeringStore.syncLoras(context, model.id);
      const r = await runOnPhone({
        context,
        experiment: exp,
        inputs,
        dials,
        loras: steeringStore.lorasFor(model.id),
        path,
        sandbox,
        onProgress: p => setProgress({...p}),
        shouldStop: () => stop.current,
      });
      if (!r.stopped) {
        setPreview(null);
      }
    } catch (error) {
      Alert.alert(lab.experimentStopped, (error as Error).message);
    } finally {
      // Steps may have changed the adapters: put back the Dials screen's choice.
      steeringStore.forgetLoras(context.id);
      await steeringStore.syncLoras(context, model.id).catch(() => undefined);
      deactivateKeepAwake();
      modelStore.enableAutoRelease('lab');
      runInAction(() => {
        steeringStore.labRunning = false;
      });
      await refresh();
      setProgress(null);
    }
  };

  const runPreview = async () => {
    setPreviewing(true);
    try {
      const r = await dryRun({
        experiment: exp,
        inputs,
        dials,
        dialDir: '(preview)',
        datasets: DATASETS,
        traceTrials: 2,
      });
      setPreview({
        calls: r.calls,
        traces: r.traces.slice(0, 40),
        trials: r.trials,
      });
    } catch (error) {
      Alert.alert(lab.previewProblem, (error as Error).message);
    } finally {
      setPreviewing(false);
    }
  };

  const shown = useMemo(() => transformRows(exp, rows), [exp, rows]);
  const summary = useMemo(() => summarize(exp, rows), [exp, rows]);

  const exportCsv = () => {
    const columns = [...new Set(shown.flatMap(r => Object.keys(r)))];
    const cell = (v: Value | undefined) =>
      v === undefined || v === null
        ? ''
        : typeof v === 'object'
          ? JSON.stringify(v)
          : (v as string | number | boolean);
    return shareTextFile(
      toCsv([columns, ...shown.map(r => columns.map(c => cell(r[c]) as any))]),
      `${exp.id}_${Date.now()}.csv`,
      'text/csv',
    );
  };

  const exportAll = async () => {
    const r = await readRun(path);
    return shareTextFile(
      JSON.stringify(
        {
          experiment: r.start?.experiment ?? exp,
          settings: r.start?.inputs ?? inputs,
          fingerprint: r.start?.fingerprint,
          started: r.start?.at,
          model: model?.name,
          rows: transformRows(exp, r.rows),
        },
        null,
        2,
      ),
      `${exp.id}_${Date.now()}.json`,
      'application/json',
    );
  };

  const copyAndEdit = async () => {
    const copy = await experimentStore.copy(exp);
    onOpen(copy.id);
    navigation.navigate(ROUTES.EXPERIMENT, {id: copy.id});
  };

  const remove = () =>
    Alert.alert(lab.deleteTitle, t(lab.deleteMessage, {name: text.name}), [
      {text: lab.cancel, style: 'cancel'},
      {
        text: lab.delete,
        style: 'destructive',
        onPress: async () => {
          await experimentStore.remove(exp.id);
          onBack();
        },
      },
    ]);

  const canStart =
    !!context &&
    !!model &&
    errors.length === 0 &&
    missing.length === 0 &&
    !modelStore.inferencing &&
    !steeringStore.building;

  return (
    <ScrollView
      style={{backgroundColor: theme.colors.surface}}
      contentContainerStyle={styles.content}
      testID="run-panel">
      <View style={styles.titleRow}>
        <IconButton
          icon="arrow-left"
          disabled={running}
          onPress={onBack}
          accessibilityLabel={lab.allExperiments}
        />
        <Text variant="titleLarge" style={styles.grow}>
          {text.name}
        </Text>
      </View>
      <View style={styles.tags}>
        {exp.builtIn ? (
          <Tag icon="lock-outline" label={lab.builtInCopyToChange} />
        ) : (
          <Tag icon="account-edit-outline" label={lab.yours} />
        )}
        <Tag
          icon={exp.textFormat === 'chat' ? 'chat-outline' : 'text'}
          label={exp.textFormat === 'chat' ? lab.chatFormat : lab.plainText}
        />
        {code && <Tag icon="code-braces" label={lab.containsCode} warn />}
      </View>
      {!!text.description && (
        <Text variant="bodyMedium" style={styles.gap}>
          {text.description}
        </Text>
      )}

      <View style={styles.actions}>
        {exp.builtIn ? (
          <Button
            mode="contained-tonal"
            icon="content-copy"
            disabled={running}
            onPress={copyAndEdit}>
            {lab.copyAndEdit}
          </Button>
        ) : (
          <Button
            mode="contained-tonal"
            icon="pencil-outline"
            disabled={running}
            onPress={() =>
              navigation.navigate(ROUTES.EXPERIMENT, {id: exp.id})
            }>
            {lab.edit}
          </Button>
        )}
        <Button
          mode="outlined"
          icon="eye-outline"
          loading={previewing}
          disabled={running}
          onPress={runPreview}>
          {lab.preview}
        </Button>
        <Button
          mode="text"
          icon="share-variant-outline"
          onPress={() =>
            shareTextFile(
              experimentStore.exportText(exp),
              `${exp.id}.json`,
              'application/json',
            )
          }>
          {lab.shareFile}
        </Button>
        {!exp.builtIn && (
          <Button
            mode="text"
            icon="delete-outline"
            textColor={theme.colors.error}
            disabled={running}
            onPress={remove}>
            {lab.delete}
          </Button>
        )}
      </View>

      {code && (
        <Card
          mode="outlined"
          style={[styles.gap, {borderColor: theme.colors.tertiary}]}>
          <Card.Content>
            <View style={styles.titleRow}>
              <Icon
                source="shield-lock-outline"
                size={20}
                color={theme.colors.tertiary}
              />
              <Text variant="titleSmall" style={[styles.grow, styles.iconText]}>
                {lab.runsOwnCode}
              </Text>
            </View>
            <Text variant="bodySmall" style={styles.gap}>
              {lab.sandboxNote}
            </Text>
            <Button
              compact
              mode="text"
              onPress={() => setShowCode(!showCode)}
              style={styles.left}>
              {showCode ? lab.hideCode : lab.readCode}
            </Button>
            {showCode &&
              codeOf(exp).map(c => (
                <View key={c.where} style={styles.gap}>
                  <Text variant="labelMedium">{c.where}</Text>
                  <Text
                    style={[
                      styles.mono,
                      {backgroundColor: theme.colors.surfaceContainerHigh},
                    ]}>
                    {c.source}
                  </Text>
                </View>
              ))}
          </Card.Content>
        </Card>
      )}

      {errors.length > 0 && (
        <Card
          mode="outlined"
          style={[styles.gap, {borderColor: theme.colors.error}]}>
          <Card.Content>
            <Text variant="titleSmall" style={{color: theme.colors.error}}>
              {t(
                errors.length > 1
                  ? lab.problemsToFixMany
                  : lab.problemsToFixOne,
                {count: errors.length},
              )}
            </Text>
            {errors.slice(0, 6).map((p, i) => (
              <Text key={i} variant="bodySmall" style={styles.line}>
                {`${p.where}: ${p.message}`}
              </Text>
            ))}
          </Card.Content>
        </Card>
      )}

      {(exp.inputs?.length ?? 0) > 0 && (
        <Card mode="outlined" style={styles.gap}>
          <Card.Content>
            <Text variant="titleMedium">{lab.settings}</Text>
            {exp.inputs!.map(input => (
              <InputControl
                key={input.name}
                input={input}
                value={inputs[input.name]}
                disabled={running}
                text={text}
                onChange={v => experimentStore.setInput(exp.id, input.name, v)}
              />
            ))}
          </Card.Content>
        </Card>
      )}

      <Card mode="outlined" style={styles.gap}>
        <Card.Content>
          <Text variant="titleMedium">{lab.run}</Text>
          {!context || !model ? (
            <Text variant="bodyMedium" style={styles.gap}>
              {lab.loadModel}
            </Text>
          ) : missing.length > 0 ? (
            <Text
              variant="bodyMedium"
              style={[styles.gap, {color: theme.colors.error}]}>
              {t(lab.missingDials, {
                dials: missing.map(id => steeringStore.nameOf(id)).join(', '),
              })}
            </Text>
          ) : (
            <Text
              variant="bodySmall"
              style={[styles.gap, {color: theme.colors.onSurfaceVariant}]}>
              {t(lab.onModel, {model: model.name})}
            </Text>
          )}
          {progress ? (
            <>
              <Text variant="bodyMedium" style={styles.gap}>
                {t(lab.progressLine, {
                  stage: progress.stage,
                  done: progress.done,
                  total: progress.total,
                })}
              </Text>
              <ProgressBar
                progress={progress.total ? progress.done / progress.total : 0}
                style={styles.gap}
              />
              <Text
                variant="bodySmall"
                style={[styles.line, {color: theme.colors.onSurfaceVariant}]}>
                {exp.budget
                  ? t(lab.callsSoFarOfMax, {
                      calls: progress.calls,
                      budget: exp.budget,
                    })
                  : t(lab.callsSoFar, {calls: progress.calls})}
              </Text>
              <Button
                icon="stop"
                style={styles.gap}
                onPress={() => {
                  stop.current = true;
                  context?.stopCompletion();
                  sandbox?.abort();
                }}>
                {lab.stop}
              </Button>
            </>
          ) : (
            <Button
              mode="contained"
              icon="play"
              style={styles.gap}
              disabled={!canStart}
              onPress={start}
              testID="lab-start">
              {rows.length > 0 ? lab.continue : lab.start}
            </Button>
          )}
        </Card.Content>
      </Card>

      {preview && (
        <Card mode="outlined" style={styles.gap}>
          <Card.Content>
            <View style={styles.titleRow}>
              <Text variant="titleMedium" style={styles.grow}>
                {lab.preview}
              </Text>
              <IconButton
                icon="close"
                size={18}
                onPress={() => setPreview(null)}
              />
            </View>
            <Text
              variant="bodySmall"
              style={{color: theme.colors.onSurfaceVariant}}>
              {t(lab.previewNote, {
                calls: preview.calls,
                trials: preview.trials,
              })}
            </Text>
            {preview.traces.map((tr, i) => (
              <View key={i} style={styles.trace}>
                <View style={styles.titleRow}>
                  <Icon
                    source={TRACE_ICON[tr.kind]}
                    size={16}
                    color={theme.colors.primary}
                  />
                  <Text
                    variant="labelSmall"
                    style={[styles.iconText, styles.grow]}
                    numberOfLines={2}>
                    {tr.where}
                  </Text>
                </View>
                <Text
                  style={[
                    styles.mono,
                    {backgroundColor: theme.colors.surfaceContainerHigh},
                  ]}
                  numberOfLines={12}>
                  {tr.text}
                </Text>
              </View>
            ))}
          </Card.Content>
        </Card>
      )}

      {rows.length > 0 && (
        <Card mode="outlined" style={styles.gap}>
          <Card.Content>
            <Text variant="titleMedium">
              {t(rows.length === 1 ? lab.resultsOne : lab.resultsMany, {
                count: rows.length,
              })}
            </Text>
            {!!startedAt && (
              <Text
                variant="bodySmall"
                style={{color: theme.colors.onSurfaceVariant}}>
                {t(exp.hypotheses?.length ? lab.startedFixed : lab.started, {
                  time: new Date(startedAt).toLocaleString(),
                })}
              </Text>
            )}
            {summary.lines.map((line, i) => (
              <Text key={i} variant="bodyMedium" style={styles.line}>
                {line}
              </Text>
            ))}
            {summary.verdicts.map(v => (
              <View key={v.id} style={[styles.titleRow, styles.line]}>
                <Icon
                  source={
                    v.verdict === 'supported'
                      ? 'check-circle-outline'
                      : v.verdict === 'not supported'
                        ? 'close-circle-outline'
                        : 'help-circle-outline'
                  }
                  size={18}
                  color={
                    v.verdict === 'supported'
                      ? theme.colors.primary
                      : theme.colors.onSurfaceVariant
                  }
                />
                <Text
                  variant="bodyMedium"
                  style={[styles.iconText, styles.grow]}>
                  {t(v.note ? lab.verdictLineNote : lab.verdictLine, {
                    id: v.id,
                    statement: v.statement,
                    verdict:
                      v.verdict === 'supported'
                        ? lab.verdicts.supported
                        : v.verdict === 'not supported'
                          ? lab.verdicts.notSupported
                          : lab.verdicts.notChecked,
                    note: v.note ?? '',
                  })}
                </Text>
              </View>
            ))}
            <View style={styles.actions}>
              <Button icon="table-arrow-right" onPress={exportCsv}>
                {lab.exportCsv}
              </Button>
              <Button icon="code-json" onPress={exportAll}>
                {lab.exportAll}
              </Button>
              <Button
                icon="restart"
                textColor={theme.colors.error}
                disabled={running}
                onPress={() =>
                  Alert.alert(lab.startOverTitle, lab.startOverMessage, [
                    {text: lab.cancel, style: 'cancel'},
                    {
                      text: lab.deleteResults,
                      style: 'destructive',
                      onPress: async () => {
                        await RNFS.unlink(path).catch(() => undefined);
                        setRows([]);
                        setStartedAt(null);
                      },
                    },
                  ])
                }>
                {lab.startOver}
              </Button>
            </View>
          </Card.Content>
        </Card>
      )}
    </ScrollView>
  );
});

const styles = StyleSheet.create({
  content: {padding: 16, paddingBottom: 48},
  titleRow: {flexDirection: 'row', alignItems: 'center'},
  grow: {flex: 1},
  gap: {marginTop: 12},
  line: {marginTop: 4},
  left: {alignSelf: 'flex-start'},
  iconText: {marginLeft: 8},
  tags: {flexDirection: 'row', flexWrap: 'wrap', gap: 6},
  actions: {flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 12},
  menuButton: {flexDirection: 'row-reverse', justifyContent: 'space-between'},
  trace: {marginTop: 10},
  mono: {
    fontFamily: Platform.select({ios: 'Menlo', android: 'monospace'}),
    fontSize: 12,
    lineHeight: 17,
    padding: 8,
    borderRadius: 8,
    marginTop: 4,
  },
});
