import React, {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Alert,
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import {observer} from 'mobx-react';
import {
  useFocusEffect,
  useNavigation,
  useRoute,
} from '@react-navigation/native';
import {
  Button,
  Card,
  Icon,
  IconButton,
  Text,
  TextInput,
  TouchableRipple,
} from 'react-native-paper';

import {useTheme} from '../../hooks';
import {experimentStore} from '../../store';
import {ROUTES} from '../../utils/navigationConstants';
import {checkExperiment} from '../../services/experiments/check';
import {DATASET_INFO} from '../../services/experiments/datasets';
import {L10nContext} from '../../utils';
import {t} from '../../locales';
import {datasetText, experimentText} from '../LabScreen/labels';
import type {Value} from '../../services/experiments/expr';
import type {
  AnalysisBlock,
  Experiment,
  Input,
  Phase,
} from '../../services/experiments/types';

import {Choice, Field, Help, mono, NumberField, Toggle} from './fields';
import {StepList} from './StepEditor';

/** A section that opens and closes, with an icon and a one-line description. */
const Section: React.FC<{
  icon: string;
  title: string;
  help?: string;
  count?: number;
  startOpen?: boolean;
  children: React.ReactNode;
}> = ({icon, title, help, count, startOpen, children}) => {
  const theme = useTheme();
  const l10n = useContext(L10nContext);
  const [open, setOpen] = useState(!!startOpen);
  return (
    <Card mode="outlined" style={styles.section}>
      <TouchableRipple
        onPress={() => setOpen(!open)}
        borderless
        style={styles.ripple}>
        <View style={styles.sectionHead}>
          <Icon source={icon} size={22} color={theme.colors.primary} />
          <View style={styles.grow}>
            <Text variant="titleMedium">
              {count !== undefined
                ? t(l10n.afferent.editor.sectionWithCount, {title, count})
                : title}
            </Text>
            {!!help && (
              <Text
                variant="bodySmall"
                style={{color: theme.colors.onSurfaceVariant}}>
                {help}
              </Text>
            )}
          </View>
          <Icon
            source={open ? 'chevron-up' : 'chevron-down'}
            size={22}
            color={theme.colors.onSurfaceVariant}
          />
        </View>
      </TouchableRipple>
      {open && <View style={styles.sectionBody}>{children}</View>}
    </Card>
  );
};

/** A value written as JSON, kept as typed until it parses. */
const JsonField: React.FC<{
  label: string;
  value: Value;
  onChange: (v: Value) => void;
  help?: string;
}> = ({label, value, onChange, help}) => {
  const theme = useTheme();
  const l10n = useContext(L10nContext);
  const [text, setText] = useState(() => JSON.stringify(value, null, 1));
  const [bad, setBad] = useState(false);
  return (
    <View style={styles.field}>
      <TextInput
        mode="outlined"
        dense
        multiline
        label={label}
        value={text}
        autoCapitalize="none"
        autoCorrect={false}
        style={mono}
        error={bad}
        onChangeText={typed => {
          setText(typed);
          try {
            onChange(JSON.parse(typed));
            setBad(false);
          } catch {
            setBad(true);
          }
        }}
      />
      {bad ? (
        <Text variant="bodySmall" style={{color: theme.colors.error}}>
          {l10n.afferent.editor.notValidJson}
        </Text>
      ) : (
        !!help && <Help>{help}</Help>
      )}
    </View>
  );
};

/** Factor values: a JSON list, or an expression that gives one. */
const valuesText = (
  v: Phase['factors'] extends Array<infer F> | undefined
    ? F extends {values: infer V}
      ? V
      : never
    : never,
) => (typeof v === 'string' ? v : JSON.stringify(v));
const parseValues = (text: string): Value[] | string => {
  try {
    const v = JSON.parse(text);
    if (Array.isArray(v)) {
      return v;
    }
  } catch {
    // an expression
  }
  return text;
};

const InputEditor: React.FC<{
  input: Input;
  onChange: (i: Input) => void;
  onDelete: () => void;
}> = ({input, onChange, onDelete}) => {
  const theme = useTheme();
  const l10n = useContext(L10nContext);
  const up = (p: Partial<Input>) => onChange({...input, ...p});
  return (
    <View style={[styles.box, {borderColor: theme.colors.outlineVariant}]}>
      <View style={styles.row}>
        <Text variant="labelLarge" style={styles.grow}>
          {input.label || input.name || l10n.afferent.editor.newSetting}
        </Text>
        <IconButton
          icon="delete-outline"
          size={18}
          iconColor={theme.colors.error}
          onPress={onDelete}
        />
      </View>
      <Field
        label={l10n.afferent.editor.labelShown}
        value={input.label}
        onChange={v => up({label: v})}
      />
      <Field
        label={l10n.afferent.editor.variableName}
        value={input.name}
        onChange={v => up({name: v})}
        help={l10n.afferent.editor.variableNameHelp}
      />
      <Choice
        label={l10n.afferent.editor.kind}
        value={input.kind}
        options={[
          {value: 'number', label: l10n.afferent.editor.kindNumber},
          {value: 'dial', label: l10n.afferent.editor.kindDial},
          {value: 'choice', label: l10n.afferent.editor.kindChoice},
        ]}
        onChange={v =>
          up({
            kind: v,
            value:
              v === 'number'
                ? 1
                : v === 'dial'
                  ? 'pain_s2'
                  : (input.options?.[0]?.value ?? ''),
          })
        }
      />
      {input.kind === 'number' && (
        <>
          <NumberField
            label={l10n.afferent.editor.startingValue}
            value={Number(input.value)}
            onChange={v => up({value: v ?? 0})}
          />
          <View style={styles.row3}>
            <View style={styles.grow}>
              <NumberField
                label={l10n.afferent.editor.lowest}
                value={input.min}
                onChange={v => up({min: v})}
              />
            </View>
            <View style={styles.grow}>
              <NumberField
                label={l10n.afferent.editor.highest}
                value={input.max}
                onChange={v => up({max: v})}
              />
            </View>
            <View style={styles.grow}>
              <NumberField
                label={l10n.afferent.editor.step}
                value={input.step}
                onChange={v => up({step: v})}
              />
            </View>
          </View>
          <Help>{l10n.afferent.editor.sliderHelp}</Help>
        </>
      )}
      {input.kind === 'dial' && (
        <>
          <Field
            label={l10n.afferent.editor.startingDial}
            value={String(input.value)}
            onChange={v => up({value: v})}
          />
          <Field
            label={l10n.afferent.editor.dialGroup}
            value={input.group}
            onChange={v => up({group: v || undefined})}
            help={l10n.afferent.editor.dialGroupHelp}
          />
        </>
      )}
      {input.kind === 'choice' && (
        <>
          <Field
            label={l10n.afferent.editor.choiceOptions}
            kind="template"
            value={(input.options ?? [])
              .map(o => `${o.value} = ${o.label}`)
              .join('\n')}
            onChange={text =>
              up({
                options: text
                  .split('\n')
                  .filter(l => l.trim())
                  .map(l => {
                    const [v, ...rest] = l.split('=');
                    return {
                      value: v.trim(),
                      label: rest.join('=').trim() || v.trim(),
                    };
                  }),
              })
            }
          />
          <Field
            label={l10n.afferent.editor.startingValue}
            value={String(input.value)}
            onChange={v => up({value: v})}
          />
        </>
      )}
      <Field
        label={l10n.afferent.editor.helpOptional}
        value={input.help}
        onChange={v => up({help: v || undefined})}
      />
    </View>
  );
};

const AnalysisEditor: React.FC<{
  block: AnalysisBlock;
  onChange: (b: AnalysisBlock) => void;
  onDelete: () => void;
}> = ({block, onChange, onDelete}) => {
  const theme = useTheme();
  const l10n = useContext(L10nContext);
  return (
    <View style={[styles.box, {borderColor: theme.colors.outlineVariant}]}>
      <View style={styles.row}>
        <Text variant="labelLarge" style={styles.grow}>
          {block.name || l10n.afferent.editor.newResult}
        </Text>
        <IconButton
          icon="delete-outline"
          size={18}
          iconColor={theme.colors.error}
          onPress={onDelete}
        />
      </View>
      <Choice
        label={l10n.afferent.editor.kind}
        value={block.type}
        options={[
          {value: 'mean', label: l10n.afferent.editor.resultMean},
          {value: 'rate', label: l10n.afferent.editor.resultRate},
          {value: 'difference', label: l10n.afferent.editor.resultDifference},
          {value: 'zscore', label: l10n.afferent.editor.resultZscore},
        ]}
        onChange={kind =>
          onChange(
            kind === 'difference'
              ? {
                  type: kind,
                  name: block.name,
                  value: 'value' in block ? block.value : '',
                  a: '',
                  b: '',
                }
              : kind === 'zscore'
                ? {
                    type: kind,
                    name: block.name,
                    columns: "without(columns, 'id')",
                    replace: false,
                  }
                : {
                    type: kind,
                    name: block.name,
                    value: 'value' in block ? block.value : '',
                  },
          )
        }
      />
      <Field
        label={l10n.afferent.editor.name}
        value={block.name}
        onChange={v => onChange({...block, name: v})}
        help={l10n.afferent.editor.resultNameHelp}
      />
      {block.type !== 'zscore' && (
        <Field
          label={l10n.afferent.editor.rowValue}
          kind="expr"
          value={block.value}
          onChange={v => onChange({...block, value: v})}
          help={l10n.afferent.editor.rowValueHelp}
        />
      )}
      {(block.type === 'mean' || block.type === 'rate') && (
        <>
          <Field
            label={l10n.afferent.editor.groupBy}
            value={(block.by ?? []).join(', ')}
            onChange={v =>
              onChange({
                ...block,
                by: v
                  .split(',')
                  .map(x => x.trim())
                  .filter(Boolean),
              })
            }
            help={l10n.afferent.editor.groupByHelp}
          />
          <Field
            label={l10n.afferent.editor.onlyRowsWhere}
            kind="expr"
            value={block.where}
            onChange={v => onChange({...block, where: v || undefined})}
          />
        </>
      )}
      {block.type === 'difference' && (
        <>
          <Field
            label={l10n.afferent.editor.groupA}
            kind="expr"
            value={block.a}
            onChange={v => onChange({...block, a: v})}
          />
          <Field
            label={l10n.afferent.editor.groupB}
            kind="expr"
            value={block.b}
            onChange={v => onChange({...block, b: v})}
          />
          <Help>{l10n.afferent.editor.differenceHelp}</Help>
        </>
      )}
      {block.type === 'zscore' && (
        <>
          <Field
            label={l10n.afferent.editor.columns}
            kind="expr"
            value={block.columns}
            onChange={v => onChange({...block, columns: v})}
            help={l10n.afferent.editor.columnsHelp}
          />
          <Toggle
            label={l10n.afferent.editor.replaceColumns}
            value={!!block.replace}
            onChange={v => onChange({...block, replace: v})}
          />
        </>
      )}
    </View>
  );
};

export const ExperimentEditorScreen: React.FC = observer(() => {
  const theme = useTheme();
  const l10n = useContext(L10nContext);
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const id: string | undefined = route.params?.id;
  const saved = experimentStore.find(id);
  const [draft, setDraft] = useState<Experiment | undefined>(
    saved && JSON.parse(JSON.stringify(saved)),
  );
  const [dirty, setDirty] = useState(false);
  const [savedNote, setSavedNote] = useState(false);

  // A different experiment was opened while this screen stayed mounted.
  useEffect(() => {
    if (saved && saved.id !== draft?.id) {
      setDraft(JSON.parse(JSON.stringify(saved)));
      setDirty(false);
    }
  }, [saved, draft?.id]);

  const problems = useMemo(
    () => (draft ? checkExperiment(draft) : []),
    [draft],
  );
  const errors = problems.filter(p => p.level === 'error');

  const leave = () => {
    if (!dirty) {
      navigation.navigate(ROUTES.LAB);
      return;
    }
    Alert.alert(
      l10n.afferent.editor.leaveTitle,
      l10n.afferent.editor.leaveMessage,
      [
        {text: l10n.afferent.editor.keepEditing, style: 'cancel'},
        {
          text: l10n.afferent.editor.discard,
          style: 'destructive',
          onPress: () => {
            setDraft(saved && JSON.parse(JSON.stringify(saved)));
            setDirty(false);
            navigation.navigate(ROUTES.LAB);
          },
        },
      ],
    );
  };

  const leaveRef = useRef(leave);
  leaveRef.current = leave;
  // Only while this screen is showing: drawer screens stay mounted in the background.
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        leaveRef.current();
        return true;
      });
      return () => sub.remove();
    }, []),
  );
  useLayoutEffect(() => {
    navigation.setOptions({
      headerLeft: () => (
        <IconButton
          icon="arrow-left"
          onPress={() => leaveRef.current()}
          accessibilityLabel={l10n.afferent.editor.backToLab}
        />
      ),
    });
  }, [navigation, l10n]);

  if (!draft || draft.builtIn) {
    return (
      <View style={[styles.empty, {backgroundColor: theme.colors.surface}]}>
        <Text variant="bodyLarge">
          {draft?.builtIn
            ? l10n.afferent.editor.builtInLocked
            : l10n.afferent.editor.gone}
        </Text>
        <Button
          style={styles.field}
          onPress={() => navigation.navigate(ROUTES.LAB)}>
          {l10n.afferent.editor.backToLab}
        </Button>
      </View>
    );
  }

  const up = (patch: Partial<Experiment>) => {
    setDraft({...draft, ...patch});
    setDirty(true);
    setSavedNote(false);
  };
  const upPhase = (i: number, patch: Partial<Phase>) =>
    up({phases: draft.phases.map((p, k) => (k === i ? {...p, ...patch} : p))});
  const blocks = Object.keys(draft.blocks ?? {});

  const save = async () => {
    try {
      await experimentStore.save(draft);
      setDirty(false);
      setSavedNote(true);
    } catch (e) {
      Alert.alert(l10n.afferent.editor.notSaved, (e as Error).message);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        style={{backgroundColor: theme.colors.surface}}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        testID="experiment-editor">
        <Section
          icon="information-outline"
          title={l10n.afferent.editor.about}
          help={l10n.afferent.editor.aboutHelp}
          startOpen>
          <Field
            label={l10n.afferent.editor.name}
            value={draft.name}
            onChange={v => up({name: v})}
          />
          <Field
            label={l10n.afferent.editor.description}
            kind="template"
            value={draft.description}
            onChange={v => up({description: v})}
          />
          <Choice
            label={l10n.afferent.editor.textFormat}
            value={draft.textFormat}
            options={[
              {value: 'chat', label: l10n.afferent.editor.chatFormat},
              {value: 'raw', label: l10n.afferent.editor.plainText},
            ]}
            onChange={v => up({textFormat: v})}
            help={l10n.afferent.editor.textFormatHelp}
          />
          <NumberField
            label={l10n.afferent.editor.seed}
            value={draft.seed}
            onChange={v => up({seed: v ?? 0})}
            help={l10n.afferent.editor.seedHelp}
          />
          <NumberField
            label={l10n.afferent.editor.budget}
            value={draft.budget}
            onChange={v => up({budget: v})}
            help={l10n.afferent.editor.budgetHelp}
          />
          {draft.basedOn && (
            <Help>
              {t(l10n.afferent.editor.copiedFrom, {
                name: (() => {
                  const from = experimentStore.find(draft.basedOn);
                  return from
                    ? experimentText(l10n.afferent, from).name
                    : draft.basedOn;
                })(),
              })}
            </Help>
          )}
        </Section>

        <Section
          icon="tune"
          title={l10n.afferent.editor.settings}
          help={l10n.afferent.editor.settingsHelp}
          count={draft.inputs?.length ?? 0}>
          {(draft.inputs ?? []).map((input, i) => (
            <InputEditor
              key={i}
              input={input}
              onChange={next =>
                up({inputs: draft.inputs!.map((x, k) => (k === i ? next : x))})
              }
              onDelete={() =>
                up({inputs: draft.inputs!.filter((_, k) => k !== i)})
              }
            />
          ))}
          <Button
            compact
            mode="text"
            icon="plus"
            style={styles.left}
            onPress={() =>
              up({
                inputs: [
                  ...(draft.inputs ?? []),
                  {
                    name: `setting${(draft.inputs?.length ?? 0) + 1}`,
                    label: l10n.afferent.editor.newSetting,
                    kind: 'number',
                    value: 1,
                  },
                ],
              })
            }>
            {l10n.afferent.editor.addSetting}
          </Button>
        </Section>

        <Section
          icon="database-outline"
          title={l10n.afferent.editor.data}
          help={l10n.afferent.editor.dataHelp}
          count={Object.keys(draft.data ?? {}).length}>
          {Object.entries(draft.data ?? {}).map(([name, value]) => {
            const bundled =
              typeof value === 'string' && value.startsWith('builtin:');
            const rename = (to: string) => {
              const next: Record<string, Value> = {};
              for (const [k, v] of Object.entries(draft.data ?? {})) {
                next[k === name ? to : k] = v;
              }
              up({data: next});
            };
            return (
              <View
                key={name}
                style={[
                  styles.box,
                  {borderColor: theme.colors.outlineVariant},
                ]}>
                <View style={styles.row}>
                  <View style={styles.grow}>
                    <Field
                      label={l10n.afferent.editor.name}
                      value={name}
                      onChange={rename}
                    />
                  </View>
                  <IconButton
                    icon="delete-outline"
                    size={18}
                    iconColor={theme.colors.error}
                    onPress={() => {
                      const next = {...draft.data};
                      delete next[name];
                      up({data: next});
                    }}
                  />
                </View>
                {bundled ? (
                  <Choice
                    label={l10n.afferent.editor.bundledData}
                    value={value as string}
                    options={Object.entries(DATASET_INFO).map(([k, label]) => ({
                      value: `builtin:${k}`,
                      label: datasetText(l10n.afferent, k, label),
                    }))}
                    onChange={v => up({data: {...draft.data, [name]: v}})}
                  />
                ) : (
                  <JsonField
                    label={l10n.afferent.editor.value}
                    value={value}
                    onChange={v => up({data: {...draft.data, [name]: v}})}
                  />
                )}
              </View>
            );
          })}
          <View style={styles.actions}>
            <Button
              compact
              mode="text"
              icon="plus"
              onPress={() =>
                up({
                  data: {
                    ...draft.data,
                    [`list${Object.keys(draft.data ?? {}).length + 1}`]: [
                      'first',
                      'second',
                    ],
                  },
                })
              }>
              {l10n.afferent.editor.ownList}
            </Button>
            <Button
              compact
              mode="text"
              icon="package-variant"
              onPress={() =>
                up({
                  data: {
                    ...draft.data,
                    [`bundled${Object.keys(draft.data ?? {}).length + 1}`]:
                      'builtin:paper.neutral50',
                  },
                })
              }>
              {l10n.afferent.editor.bundledData}
            </Button>
          </View>
        </Section>

        <Section
          icon="cog-play-outline"
          title={l10n.afferent.editor.setup}
          help={l10n.afferent.editor.setupHelp}
          count={draft.setup?.length ?? 0}>
          <StepList
            steps={draft.setup ?? []}
            onChange={v => up({setup: v})}
            blocks={blocks}
          />
        </Section>

        {draft.phases.map((phase, i) => (
          <Section
            key={i}
            icon="layers-triple-outline"
            title={t(l10n.afferent.editor.stageTitle, {
              number: i + 1,
              name: phase.name || l10n.afferent.editor.unnamed,
            })}
            help={l10n.afferent.editor.stageHelp}
            count={phase.trial.length}
            startOpen={draft.phases.length === 1}>
            <Field
              label={l10n.afferent.editor.stageName}
              value={phase.name}
              onChange={v => upPhase(i, {name: v})}
            />
            <Text variant="labelLarge" style={styles.field}>
              {l10n.afferent.editor.factors}
            </Text>
            {(phase.factors ?? []).map((f, j) => (
              <View
                key={j}
                style={[
                  styles.box,
                  {borderColor: theme.colors.outlineVariant},
                ]}>
                <View style={styles.row}>
                  <View style={styles.grow}>
                    <Field
                      label={l10n.afferent.editor.factorName}
                      value={f.name}
                      onChange={v =>
                        upPhase(i, {
                          factors: phase.factors!.map((x, k) =>
                            k === j ? {...x, name: v} : x,
                          ),
                        })
                      }
                    />
                  </View>
                  <IconButton
                    icon="delete-outline"
                    size={18}
                    iconColor={theme.colors.error}
                    onPress={() =>
                      upPhase(i, {
                        factors: phase.factors!.filter((_, k) => k !== j),
                      })
                    }
                  />
                </View>
                <Field
                  label={l10n.afferent.editor.values}
                  kind="expr"
                  value={valuesText(f.values)}
                  onChange={text =>
                    upPhase(i, {
                      factors: phase.factors!.map((x, k) =>
                        k === j ? {...x, values: parseValues(text)} : x,
                      ),
                    })
                  }
                  help={l10n.afferent.editor.valuesHelp}
                />
              </View>
            ))}
            <Button
              compact
              mode="text"
              icon="plus"
              style={styles.left}
              onPress={() =>
                upPhase(i, {
                  factors: [
                    ...(phase.factors ?? []),
                    {
                      name: `factor${(phase.factors?.length ?? 0) + 1}`,
                      values: [0, 1],
                    },
                  ],
                })
              }>
              {l10n.afferent.editor.addFactor}
            </Button>
            <Field
              label={l10n.afferent.editor.trialsPerCell}
              kind="expr"
              value={phase.repeats ?? '1'}
              onChange={v => upPhase(i, {repeats: v})}
              help={l10n.afferent.editor.trialsHelp}
            />
            <Field
              label={l10n.afferent.editor.cellName}
              kind="expr"
              value={phase.cellName}
              onChange={v => upPhase(i, {cellName: v || undefined})}
              help={l10n.afferent.editor.cellNameHelp}
            />
            <Text variant="labelLarge" style={styles.field}>
              {l10n.afferent.editor.eachTrial}
            </Text>
            <StepList
              steps={phase.trial}
              onChange={v => upPhase(i, {trial: v})}
              blocks={blocks}
            />
            {draft.phases.length > 1 && (
              <View style={styles.actions}>
                <Button
                  compact
                  icon="arrow-up"
                  disabled={i === 0}
                  onPress={() => {
                    const next = [...draft.phases];
                    [next[i - 1], next[i]] = [next[i], next[i - 1]];
                    up({phases: next});
                  }}>
                  {l10n.afferent.editor.moveUp}
                </Button>
                <Button
                  compact
                  icon="delete-outline"
                  textColor={theme.colors.error}
                  onPress={() =>
                    up({phases: draft.phases.filter((_, k) => k !== i)})
                  }>
                  {l10n.afferent.editor.deleteStage}
                </Button>
              </View>
            )}
          </Section>
        ))}
        <Button
          mode="text"
          icon="plus"
          style={styles.left}
          onPress={() =>
            up({
              phases: [
                ...draft.phases,
                {
                  name: `stage${draft.phases.length + 1}`,
                  repeats: '1',
                  trial: [],
                },
              ],
            })
          }>
          {l10n.afferent.editor.addStage}
        </Button>

        <Section
          icon="puzzle-outline"
          title={l10n.afferent.editor.blocks}
          help={l10n.afferent.editor.blocksHelp}
          count={blocks.length}>
          {blocks.map(name => (
            <View
              key={name}
              style={[styles.box, {borderColor: theme.colors.outlineVariant}]}>
              <View style={styles.row}>
                <Text variant="labelLarge" style={styles.grow}>
                  {name}
                </Text>
                <IconButton
                  icon="delete-outline"
                  size={18}
                  iconColor={theme.colors.error}
                  onPress={() => {
                    const next = {...draft.blocks};
                    delete next[name];
                    up({blocks: next});
                  }}
                />
              </View>
              <StepList
                steps={draft.blocks![name]}
                onChange={v => up({blocks: {...draft.blocks, [name]: v}})}
                blocks={blocks}
              />
            </View>
          ))}
          <Button
            compact
            mode="text"
            icon="plus"
            style={styles.left}
            onPress={() =>
              up({blocks: {...draft.blocks, [`block${blocks.length + 1}`]: []}})
            }>
            {l10n.afferent.editor.addBlock}
          </Button>
        </Section>

        <Section
          icon="chart-box-outline"
          title={l10n.afferent.editor.results}
          help={l10n.afferent.editor.resultsHelp}
          count={draft.analysis?.length ?? 0}>
          {(draft.analysis ?? []).map((block, i) => (
            <AnalysisEditor
              key={i}
              block={block}
              onChange={next =>
                up({
                  analysis: draft.analysis!.map((x, k) => (k === i ? next : x)),
                })
              }
              onDelete={() =>
                up({analysis: draft.analysis!.filter((_, k) => k !== i)})
              }
            />
          ))}
          <Button
            compact
            mode="text"
            icon="plus"
            style={styles.left}
            onPress={() =>
              up({
                analysis: [
                  ...(draft.analysis ?? []),
                  {
                    type: 'mean',
                    name: `result${(draft.analysis?.length ?? 0) + 1}`,
                    value: '',
                  },
                ],
              })
            }>
            {l10n.afferent.editor.addResult}
          </Button>
        </Section>

        <Section
          icon="clipboard-check-outline"
          title={l10n.afferent.editor.hypotheses}
          help={l10n.afferent.editor.hypothesesHelp}
          count={draft.hypotheses?.length ?? 0}>
          {(draft.hypotheses ?? []).map((h, i) => {
            const set = (p: Partial<typeof h>) =>
              up({
                hypotheses: draft.hypotheses!.map((x, k) =>
                  k === i ? {...x, ...p} : x,
                ),
              });
            return (
              <View
                key={i}
                style={[
                  styles.box,
                  {borderColor: theme.colors.outlineVariant},
                ]}>
                <View style={styles.row}>
                  <View style={styles.grow}>
                    <Field
                      label={l10n.afferent.editor.shortId}
                      value={h.id}
                      onChange={v => set({id: v})}
                    />
                  </View>
                  <IconButton
                    icon="delete-outline"
                    size={18}
                    iconColor={theme.colors.error}
                    onPress={() =>
                      up({
                        hypotheses: draft.hypotheses!.filter((_, k) => k !== i),
                      })
                    }
                  />
                </View>
                <Field
                  label={l10n.afferent.editor.statement}
                  kind="template"
                  value={h.statement}
                  onChange={v => set({statement: v})}
                />
                <Field
                  label={l10n.afferent.editor.supportedWhen}
                  kind="expr"
                  value={h.rule}
                  onChange={v => set({rule: v})}
                  help={l10n.afferent.editor.supportedWhenHelp}
                />
              </View>
            );
          })}
          <Button
            compact
            mode="text"
            icon="plus"
            style={styles.left}
            onPress={() =>
              up({
                hypotheses: [
                  ...(draft.hypotheses ?? []),
                  {
                    id: `H${(draft.hypotheses?.length ?? 0) + 1}`,
                    statement: '',
                    rule: '',
                  },
                ],
              })
            }>
            {l10n.afferent.editor.addHypothesis}
          </Button>
        </Section>

        {problems.length > 0 && (
          <Card
            mode="outlined"
            style={[
              styles.section,
              {
                borderColor: errors.length
                  ? theme.colors.error
                  : theme.colors.outlineVariant,
              },
            ]}>
            <Card.Content>
              <Text
                variant="titleSmall"
                style={{
                  color: errors.length
                    ? theme.colors.error
                    : theme.colors.onSurface,
                }}>
                {t(l10n.afferent.editor.problemCounts, {
                  errors: errors.length,
                  warnings: problems.length - errors.length,
                })}
              </Text>
              {problems.map((p, i) => (
                <View key={i} style={[styles.row, styles.problem]}>
                  <Icon
                    source={
                      p.level === 'error'
                        ? 'alert-circle-outline'
                        : 'alert-outline'
                    }
                    size={16}
                    color={
                      p.level === 'error'
                        ? theme.colors.error
                        : theme.colors.onSurfaceVariant
                    }
                  />
                  <Text
                    variant="bodySmall"
                    style={[styles.grow, styles.problemText]}>
                    {`${p.where}: ${p.message}`}
                  </Text>
                </View>
              ))}
            </Card.Content>
          </Card>
        )}
      </ScrollView>
      <View
        style={[
          styles.bar,
          {
            backgroundColor: theme.colors.surfaceContainer,
            borderTopColor: theme.colors.outlineVariant,
          },
        ]}>
        <Icon
          source={
            errors.length ? 'alert-circle-outline' : 'check-circle-outline'
          }
          size={20}
          color={errors.length ? theme.colors.error : theme.colors.primary}
        />
        <Text variant="bodyMedium" style={[styles.grow, styles.problemText]}>
          {errors.length
            ? t(
                errors.length > 1
                  ? l10n.afferent.editor.problemsToFixOther
                  : l10n.afferent.editor.problemsToFixOne,
                {count: errors.length},
              )
            : savedNote
              ? l10n.afferent.editor.saved
              : dirty
                ? l10n.afferent.editor.notSavedYet
                : l10n.afferent.editor.readyToRun}
        </Text>
        <Button
          mode="contained"
          icon="content-save-outline"
          disabled={!dirty}
          onPress={save}
          testID="experiment-save">
          {l10n.afferent.editor.save}
        </Button>
      </View>
    </KeyboardAvoidingView>
  );
});

const styles = StyleSheet.create({
  flex: {flex: 1},
  content: {padding: 16, paddingBottom: 96},
  empty: {flex: 1, padding: 24},
  section: {marginTop: 12, overflow: 'hidden'},
  ripple: {borderRadius: 12},
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    gap: 12,
  },
  sectionBody: {paddingHorizontal: 12, paddingBottom: 12},
  grow: {flex: 1},
  field: {marginTop: 10},
  row: {flexDirection: 'row', alignItems: 'center'},
  row3: {flexDirection: 'row', gap: 8},
  left: {alignSelf: 'flex-start', marginTop: 6},
  actions: {flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 6},
  box: {borderWidth: 1, borderRadius: 10, padding: 10, marginTop: 10},
  problem: {marginTop: 6, alignItems: 'flex-start'},
  problemText: {marginLeft: 8},
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
