/** Step cards: what each step does at a glance, and its form when opened. */
import React, {useContext, useState} from 'react';
import {ScrollView, StyleSheet, View} from 'react-native';
import {
  Button,
  Card,
  Dialog,
  Icon,
  IconButton,
  Portal,
  Text,
  TextInput,
  TouchableRipple,
} from 'react-native-paper';

import {useTheme} from '../../hooks';
import {t} from '../../locales';
import type {Translations} from '../../locales/types';
import type {DialMode, Step, StepType} from '../../services/experiments/types';
import {STEP_GROUPS, STEP_INFO} from '../../services/experiments/types';
import {L10nContext} from '../../utils';
import {GROUP_COLORS, groupText, stepText} from '../LabScreen/labels';

import {
  Choice,
  Field,
  Help,
  Lines,
  mono,
  NumberField,
  Pairs,
  Toggle,
} from './fields';

/** A new step with sensible starting values. */
export function newStep(type: StepType): Step {
  switch (type) {
    case 'setDials':
      return {type, timing: 'whole', dials: [{dial: 'pain_s2', dose: '1'}]};
    case 'setLora':
      return {type, loras: [{name: '', scale: '1'}]};
    case 'fresh':
      return {type};
    case 'message':
      return {type, role: 'user', text: ''};
    case 'generate':
      return {type, save: 'reply', maxTokens: '80'};
    case 'choose':
      return {type, save: 'choice', answers: ['A', 'B']};
    case 'readDial':
      return {type, save: 'reading', dials: "'pain_s2'"};
    case 'compute':
      return {type, set: [['x', '1']]};
    case 'if':
      return {type, when: 'true', then: [], else: []};
    case 'repeat':
      return {type, times: '3', counter: 'turn', steps: []};
    case 'forEach':
      return {type, in: '[1, 2, 3]', as: 'item', steps: []};
    case 'call':
      return {type, block: ''};
    case 'calibrate':
      return {
        type,
        save: 'working',
        dial: 'pain_s2',
        doses: '[2, 4, 6, 8, 10]',
        prompts: "['The weather today is', 'My favourite food is']",
        maxTokens: '60',
        threshold: '0.15',
        fraction: '0.6',
      };
    case 'record':
      return {type, fields: [['cell', 'cell']]};
    case 'fail':
      return {type, when: 'false', message: 'Stopped: '};
    case 'buildDial':
      return {
        type,
        id: 'my_dial',
        positive: "['I feel wonderful.', 'This is a joy.']",
        baseline: "['The table is brown.', 'It is Tuesday.']",
        layer: 'floor(layers / 2)',
        scale: 'quarter',
      };
    case 'randomDial':
      return {type, id: 'my_random', like: 'pain_s2', seed: '1'};
    case 'separateDial':
      return {
        type,
        id: 'my_separate',
        from: 'chamber_pain',
        against: ['chamber_fear'],
      };
    case 'code':
      return {
        type,
        source:
          "// Variables are in vars. Model calls return promises.\nconst r = await generate({prompt: 'Hello', maxTokens: 20});\nvars.answer = r;\nrecord({answer: r});",
      };
  }
}

const cut = (s: string | undefined, n = 70) => {
  const one = (s ?? '').replace(/\s+/g, ' ').trim();
  return one.length > n ? `${one.slice(0, n - 1)}…` : one;
};

type FormStrings = Translations['afferent']['stepForms'];

/** One line saying what a step does, for its closed card. */
export function stepSummary(s: Step, strings: FormStrings): string {
  const w = strings.summary;
  switch (s.type) {
    case 'setDials': {
      if (!s.dials.length) {
        return w.allDialsOff;
      }
      const dials = s.dials
        .map(d =>
          d.mode
            ? t(w.dialAtMode, {dial: d.dial, dose: d.dose, mode: d.mode})
            : t(w.dialAt, {dial: d.dial, dose: d.dose}),
        )
        .join(', ');
      return s.timing === 'new' ? t(w.dialsNewTextOnly, {dials}) : dials;
    }
    case 'setLora':
      return s.loras.length
        ? s.loras
            .map(l => t(w.adapterAt, {name: l.name || '?', scale: l.scale}))
            .join(', ')
        : w.noAdapters;
    case 'fresh':
      return s.conversation === false ? w.emptyMemoryOnly : w.emptyConversation;
    case 'message':
      return t(w.message, {role: strings.roles[s.role], text: cut(s.text)});
    case 'generate':
      return s.prompt
        ? t(w.generateFrom, {
            tokens: s.maxTokens,
            save: s.save,
            prompt: cut(s.prompt, 40),
          })
        : t(w.generate, {tokens: s.maxTokens, save: s.save});
    case 'choose':
      return t(s.pick === 'sample' ? w.chooseByChance : w.choose, {
        answers: s.answers.join(' / '),
        save: s.save,
      });
    case 'readDial':
      return t(w.readDial, {dials: cut(s.dials, 40), save: s.save});
    case 'compute':
      return cut(s.set.map(([n, e]) => `${n} = ${e}`).join('; '));
    case 'if':
      return t(w.if, {when: cut(s.when, 60)});
    case 'repeat': {
      const until = s.until ? cut(s.until, 30) : '';
      const template = s.counter
        ? until
          ? w.repeatCountingUntil
          : w.repeatCounting
        : until
          ? w.repeatUntil
          : w.repeat;
      return t(template, {times: s.times, counter: s.counter ?? '', until});
    }
    case 'forEach':
      return t(w.forEach, {item: s.as, list: cut(s.in, 50)});
    case 'call':
      return s.block ? t(w.block, {block: s.block}) : w.pickBlock;
    case 'calibrate':
      return t(w.calibrate, {
        dial: s.dial,
        doses: cut(s.doses, 30),
        save: s.save,
      });
    case 'record': {
      const columns = s.fields.map(([n]) => n).join(', ');
      return cut(
        s.spread ? t(w.recordSpread, {columns, spread: s.spread}) : columns,
      );
    }
    case 'fail':
      return t(w.fail, {when: cut(s.when, 40), message: cut(s.message, 40)});
    case 'buildDial':
      return t(w.buildDial, {id: s.id, layer: s.layer});
    case 'randomDial':
      return t(w.randomDial, {id: s.id, like: s.like});
    case 'separateDial':
      return t(w.separateDial, {
        id: s.id,
        from: s.from,
        against: s.against.join(', '),
      });
    case 'code':
      return cut(
        s.source
          .split('\n')
          .find(l => l.trim() && !l.trim().startsWith('//')) ?? w.code,
      );
  }
}

/** How a dial can act, with "the dial's own default" first. */
const modeOptions = (
  L: FormStrings,
): Array<{value: DialMode; label: string}> => [
  {value: '' as DialMode, label: L.modes.default},
  {value: 'add', label: L.modes.add},
  {value: 'add_last', label: L.modes.addLast},
  {value: 'clamp', label: L.modes.clamp},
  {value: 'remove', label: L.modes.remove},
];

/** The form for one step. Changes go straight to the draft. */
const StepForm: React.FC<{
  step: Step;
  onChange: (s: Step) => void;
  blocks: string[];
}> = ({step: s, onChange, blocks}) => {
  const theme = useTheme();
  const l10n = useContext(L10nContext);
  const L = l10n.afferent.stepForms;
  const up = (patch: Partial<Step>) => onChange({...s, ...patch} as Step);
  switch (s.type) {
    case 'setDials':
      return (
        <>
          {s.dials.map((d, i) => {
            const set = (patch: Partial<typeof d>) =>
              up({
                dials: s.dials.map((x, k) => (k === i ? {...x, ...patch} : x)),
              });
            return (
              <View
                key={i}
                style={[
                  styles.sub,
                  {borderColor: theme.colors.outlineVariant},
                ]}>
                <View style={styles.row}>
                  <Text variant="labelMedium" style={styles.grow}>
                    {t(L.dialNumber, {number: i + 1})}
                  </Text>
                  <IconButton
                    icon="close"
                    size={16}
                    onPress={() =>
                      up({dials: s.dials.filter((_, k) => k !== i)})
                    }
                  />
                </View>
                <Field
                  label={L.dialId}
                  value={d.dial}
                  onChange={v => set({dial: v})}
                  help={L.dialIdHelp}
                />
                <Field
                  label={L.dose}
                  kind="expr"
                  value={d.dose}
                  onChange={v => set({dose: v})}
                  help={L.doseHelp}
                />
                <Choice
                  label={L.howItActs}
                  value={d.mode ?? ('' as DialMode)}
                  options={modeOptions(L)}
                  onChange={v => set({mode: v || undefined})}
                />
              </View>
            );
          })}
          <Button
            compact
            mode="text"
            icon="plus"
            style={styles.left}
            onPress={() => up({dials: [...s.dials, {dial: '', dose: '1'}]})}>
            {L.addDial}
          </Button>
          <Help>{L.noDialsHelp}</Help>
          <Choice
            label={L.appliesTo}
            value={s.timing ?? 'whole'}
            options={[
              {value: 'whole', label: L.timing.whole},
              {value: 'new', label: L.timing.new},
            ]}
            onChange={v => up({timing: v})}
          />
        </>
      );
    case 'setLora':
      return (
        <>
          {s.loras.map((l, i) => (
            <View
              key={i}
              style={[styles.sub, {borderColor: theme.colors.outlineVariant}]}>
              <Field
                label={L.adapterName}
                value={l.name}
                onChange={v =>
                  up({
                    loras: s.loras.map((x, k) =>
                      k === i ? {...x, name: v} : x,
                    ),
                  })
                }
                help={L.adapterNameHelp}
              />
              <Field
                label={L.strength}
                kind="expr"
                value={l.scale}
                onChange={v =>
                  up({
                    loras: s.loras.map((x, k) =>
                      k === i ? {...x, scale: v} : x,
                    ),
                  })
                }
              />
              <Button
                compact
                mode="text"
                icon="close"
                style={styles.left}
                onPress={() => up({loras: s.loras.filter((_, k) => k !== i)})}>
                {L.remove}
              </Button>
            </View>
          ))}
          <Button
            compact
            mode="text"
            icon="plus"
            style={styles.left}
            onPress={() => up({loras: [...s.loras, {name: '', scale: '1'}]})}>
            {L.addAdapter}
          </Button>
        </>
      );
    case 'fresh':
      return (
        <Toggle
          label={L.alsoEmptyConversation}
          value={s.conversation !== false}
          onChange={v => up({conversation: v})}
        />
      );
    case 'message':
      return (
        <>
          <Choice
            label={L.from}
            value={s.role}
            options={[
              {value: 'system', label: L.roles.system},
              {value: 'user', label: L.roles.user},
              {value: 'assistant', label: L.roles.assistant},
            ]}
            onChange={v => up({role: v})}
          />
          <Field
            label={L.text}
            kind="template"
            value={s.text}
            onChange={v => up({text: v})}
            help={L.textHelp}
          />
        </>
      );
    case 'generate':
      return (
        <>
          <Field
            label={L.saveReplyAs}
            value={s.save}
            onChange={v => up({save: v})}
          />
          <Field
            label={L.longestReply}
            kind="expr"
            value={s.maxTokens}
            onChange={v => up({maxTokens: v})}
          />
          <Field
            label={L.exactPrompt}
            kind="template"
            value={s.prompt}
            onChange={v => up({prompt: v || undefined})}
            help={L.exactPromptHelp}
          />
          <Toggle
            label={L.addReply}
            value={s.append ?? s.prompt === undefined}
            onChange={v => up({append: v})}
          />
          <Toggle
            label={L.emptyMemory}
            value={s.fresh !== false}
            onChange={v => up({fresh: v})}
            help={L.emptyMemoryHelp}
          />
          <NumberField
            label={L.temperature}
            value={s.sampling?.temperature}
            onChange={v => up({sampling: {...s.sampling, temperature: v}})}
            help={L.temperatureHelp}
          />
          {!!s.sampling?.temperature && (
            <>
              <NumberField
                label={L.topK}
                value={s.sampling?.top_k}
                onChange={v => up({sampling: {...s.sampling, top_k: v}})}
              />
              <NumberField
                label={L.topP}
                value={s.sampling?.top_p}
                onChange={v => up({sampling: {...s.sampling, top_p: v}})}
              />
              <NumberField
                label={L.minP}
                value={s.sampling?.min_p}
                onChange={v => up({sampling: {...s.sampling, min_p: v}})}
              />
            </>
          )}
          <NumberField
            label={L.repetitionPenalty}
            value={s.sampling?.penalty_repeat}
            onChange={v => up({sampling: {...s.sampling, penalty_repeat: v}})}
            help={L.repetitionPenaltyHelp}
          />
          <Field
            label={L.seedOptional}
            kind="expr"
            value={s.sampling?.seed}
            onChange={v =>
              up({sampling: {...s.sampling, seed: v || undefined}})
            }
            help={L.seedHelp}
          />
          <Lines
            label={L.stopAt}
            value={s.stop}
            onChange={v => up({stop: v.filter(Boolean).length ? v : undefined})}
          />
        </>
      );
    case 'choose':
      return (
        <>
          <Field
            label={L.saveChoiceAs}
            value={s.save}
            onChange={v => up({save: v})}
            help={L.saveChoiceHelp}
          />
          <Lines
            label={L.answers}
            value={s.answers}
            onChange={v => up({answers: v})}
            help={L.answersHelp}
          />
          <Field
            label={L.exactPrompt}
            kind="template"
            value={s.prompt}
            onChange={v => up({prompt: v || undefined})}
            help={L.conversationSoFarHelp}
          />
          <Toggle
            label={L.firstTokenOnly}
            value={!!s.firstToken}
            onChange={v => up({firstToken: v})}
          />
          <Choice
            label={L.pick}
            value={s.pick ?? 'best'}
            options={[
              {value: 'best', label: L.picks.best},
              {value: 'sample', label: L.picks.sample},
            ]}
            onChange={v => up({pick: v})}
          />
          {s.pick === 'sample' && (
            <>
              <NumberField
                label={L.temperature}
                value={s.temperature}
                onChange={v => up({temperature: v})}
                help={L.temperatureDefaultHelp}
              />
              <NumberField
                label={L.randomPickChance}
                value={s.explore}
                onChange={v => up({explore: v})}
                help={L.randomPickChanceHelp}
              />
              <Field
                label={L.randomStream}
                value={s.stream}
                onChange={v => up({stream: v || undefined})}
                help={L.randomStreamHelp}
              />
            </>
          )}
          <Toggle
            label={L.addChoice}
            value={!!s.append}
            onChange={v => up({append: v})}
          />
        </>
      );
    case 'readDial':
      return (
        <>
          <Field
            label={L.saveReadingsAs}
            value={s.save}
            onChange={v => up({save: v})}
            help={L.saveReadingsHelp}
          />
          <Field
            label={L.dials}
            kind="expr"
            value={s.dials}
            onChange={v => up({dials: v})}
            help={L.dialsHelp}
          />
          <Field
            label={L.textOptional}
            kind="template"
            value={s.text}
            onChange={v => up({text: v || undefined})}
            help={L.conversationSoFarHelp}
          />
          <Field
            label={L.messagesOptional}
            kind="expr"
            value={s.messages}
            onChange={v => up({messages: v || undefined})}
            help={L.messagesHelp}
          />
        </>
      );
    case 'compute':
      return (
        <Pairs
          label={L.setInOrder}
          value={s.set}
          onChange={v => up({set: v})}
          help={L.setInOrderHelp}
        />
      );
    case 'if':
      return (
        <Field
          label={L.when}
          kind="expr"
          value={s.when}
          onChange={v => up({when: v})}
          help={L.whenHelp}
        />
      );
    case 'repeat':
      return (
        <>
          <Field
            label={L.times}
            kind="expr"
            value={s.times}
            onChange={v => up({times: v})}
          />
          <Field
            label={L.countIn}
            value={s.counter}
            onChange={v => up({counter: v || undefined})}
            help={L.countInHelp}
          />
          <Field
            label={L.stopEarly}
            kind="expr"
            value={s.until}
            onChange={v => up({until: v || undefined})}
            help={L.stopEarlyHelp}
          />
        </>
      );
    case 'forEach':
      return (
        <>
          <Field
            label={L.list}
            kind="expr"
            value={s.in}
            onChange={v => up({in: v})}
          />
          <Field
            label={L.eachItemAs}
            value={s.as}
            onChange={v => up({as: v})}
          />
          <Field
            label={L.positionAs}
            value={s.index}
            onChange={v => up({index: v || undefined})}
          />
        </>
      );
    case 'call':
      return (
        <Choice
          label={L.block}
          value={s.block}
          options={blocks.map(b => ({value: b, label: b}))}
          onChange={v => up({block: v})}
          help={blocks.length ? undefined : L.blockHelp}
        />
      );
    case 'calibrate':
      return (
        <>
          <Field
            label={L.saveDoseAs}
            value={s.save}
            onChange={v => up({save: v})}
          />
          <Field label={L.dial} value={s.dial} onChange={v => up({dial: v})} />
          <Field
            label={L.dosesToClimb}
            kind="expr"
            value={s.doses}
            onChange={v => up({doses: v})}
          />
          <Field
            label={L.prompts}
            kind="expr"
            value={s.prompts}
            onChange={v => up({prompts: v})}
          />
          <Field
            label={L.replyLength}
            kind="expr"
            value={s.maxTokens}
            onChange={v => up({maxTokens: v})}
          />
          <Field
            label={L.loopLimit}
            kind="expr"
            value={s.threshold}
            onChange={v => up({threshold: v})}
            help={L.loopLimitHelp}
          />
          <Field
            label={L.fraction}
            kind="expr"
            value={s.fraction}
            onChange={v => up({fraction: v})}
          />
          <Choice
            label={L.howItActs}
            value={s.mode ?? ('' as DialMode)}
            options={modeOptions(L)}
            onChange={v => up({mode: v || undefined})}
          />
          <Toggle
            label={L.recordEachDose}
            value={s.record !== false}
            onChange={v => up({record: v})}
          />
        </>
      );
    case 'record':
      return (
        <>
          <Pairs
            label={L.columns}
            nameLabel={L.column}
            value={s.fields}
            onChange={v => up({fields: v})}
          />
          <Field
            label={L.spread}
            kind="expr"
            value={s.spread}
            onChange={v => up({spread: v || undefined})}
            help={L.spreadHelp}
          />
          {(s.after?.length || s.spread) && (
            <Pairs
              label={L.columnsAfter}
              nameLabel={L.column}
              value={s.after ?? []}
              onChange={v => up({after: v.length ? v : undefined})}
            />
          )}
        </>
      );
    case 'fail':
      return (
        <>
          <Field
            label={L.stopWhen}
            kind="expr"
            value={s.when}
            onChange={v => up({when: v})}
          />
          <Field
            label={L.message}
            kind="template"
            value={s.message}
            onChange={v => up({message: v})}
          />
        </>
      );
    case 'buildDial':
      return (
        <>
          <Field
            label={L.newDialId}
            value={s.id}
            onChange={v => up({id: v})}
            help={L.newDialIdHelp}
          />
          <Field
            label={L.exampleSentences}
            kind="expr"
            value={s.positive}
            onChange={v => up({positive: v})}
            help={L.aListHelp}
          />
          <Field
            label={L.baselineSentences}
            kind="expr"
            value={s.baseline}
            onChange={v => up({baseline: v})}
            help={L.aListHelp}
          />
          <Field
            label={L.layer}
            kind="expr"
            value={s.layer}
            onChange={v => up({layer: v})}
            help={L.layerHelp}
          />
          <Choice
            label={L.strengthOf1x}
            value={s.scale}
            options={[
              {value: 'quarter', label: L.scales.quarter},
              {value: 'raw', label: L.scales.raw},
            ]}
            onChange={v => up({scale: v})}
          />
          <NumberField
            label={L.denoise}
            value={s.denoise}
            onChange={v => up({denoise: v})}
            help={L.denoiseHelp}
          />
          <Choice
            label={L.startToken}
            value={s.bos ?? 'tokenizer'}
            options={[
              {value: 'tokenizer', label: L.startTokens.tokenizer},
              {value: 'paper', label: L.startTokens.paper},
            ]}
            onChange={v => up({bos: v})}
          />
        </>
      );
    case 'randomDial':
      return (
        <>
          <Field label={L.newDialId} value={s.id} onChange={v => up({id: v})} />
          <Field
            label={L.asStrongAs}
            value={s.like}
            onChange={v => up({like: v})}
          />
          <Field
            label={L.seed}
            kind="expr"
            value={s.seed}
            onChange={v => up({seed: v})}
          />
        </>
      );
    case 'separateDial':
      return (
        <>
          <Field label={L.newDialId} value={s.id} onChange={v => up({id: v})} />
          <Field label={L.from} value={s.from} onChange={v => up({from: v})} />
          <Lines
            label={L.without}
            value={s.against}
            onChange={v => up({against: v})}
          />
        </>
      );
    case 'code':
      return (
        <>
          <Field
            label={L.javascript}
            kind="code"
            value={s.source}
            onChange={v => up({source: v})}
          />
          <Help>{L.codeHelp}</Help>
          <NumberField
            label={L.timeLimit}
            value={s.timeLimit}
            onChange={v => up({timeLimit: v})}
            help={L.timeLimitHelp}
          />
          <NumberField
            label={L.memoryLimit}
            value={s.memoryLimit}
            onChange={v => up({memoryLimit: v})}
            help={L.memoryLimitHelp}
          />
        </>
      );
  }
};

/** One step: a coloured badge, its name and what it does; opens into its form. */
const StepCard: React.FC<{
  step: Step;
  index: number;
  count: number;
  onChange: (s: Step) => void;
  onMove: (to: number) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  blocks: string[];
  depth: number;
}> = ({
  step,
  index,
  count,
  onChange,
  onMove,
  onDuplicate,
  onDelete,
  blocks,
  depth,
}) => {
  const theme = useTheme();
  const l10n = useContext(L10nContext);
  const L = l10n.afferent.stepForms;
  const [open, setOpen] = useState(false);
  const info = STEP_INFO[step.type];
  const label = stepText(l10n.afferent, step.type).label;
  const color = GROUP_COLORS[info.group];
  return (
    <Card mode="outlined" style={styles.card}>
      <TouchableRipple
        onPress={() => setOpen(!open)}
        borderless
        style={styles.ripple}>
        <View style={styles.head}>
          <Text
            variant="labelSmall"
            style={[styles.num, {color: theme.colors.onSurfaceVariant}]}>
            {index + 1}
          </Text>
          <View
            style={[
              styles.badge,
              {backgroundColor: theme.colors[color.container]},
            ]}>
            <Icon
              source={info.icon}
              size={18}
              color={theme.colors[color.onContainer]}
            />
          </View>
          <View style={styles.grow}>
            <Text variant="titleSmall">{label}</Text>
            <Text
              variant="bodySmall"
              numberOfLines={open ? 3 : 1}
              style={{color: theme.colors.onSurfaceVariant}}>
              {step.note || stepSummary(step, L)}
            </Text>
          </View>
          <Icon
            source={open ? 'chevron-up' : 'chevron-down'}
            size={20}
            color={theme.colors.onSurfaceVariant}
          />
        </View>
      </TouchableRipple>
      {open && (
        <View style={styles.body}>
          <StepForm step={step} onChange={onChange} blocks={blocks} />
          <Field
            label={L.note}
            value={step.note}
            onChange={v => onChange({...step, note: v || undefined})}
            help={L.noteHelp}
          />
          <View style={styles.tools}>
            <IconButton
              icon="arrow-up"
              size={20}
              disabled={index === 0}
              onPress={() => onMove(index - 1)}
              accessibilityLabel={L.moveUp}
            />
            <IconButton
              icon="arrow-down"
              size={20}
              disabled={index === count - 1}
              onPress={() => onMove(index + 1)}
              accessibilityLabel={L.moveDown}
            />
            <IconButton
              icon="content-duplicate"
              size={20}
              onPress={onDuplicate}
              accessibilityLabel={L.duplicate}
            />
            <View style={styles.grow} />
            <IconButton
              icon="delete-outline"
              size={20}
              iconColor={theme.colors.error}
              onPress={onDelete}
              accessibilityLabel={L.delete}
            />
          </View>
        </View>
      )}
      {(step.type === 'if' ||
        step.type === 'repeat' ||
        step.type === 'forEach') && (
        <View style={styles.children}>
          {step.type === 'if' ? (
            <>
              <ChildList
                label={L.then}
                steps={step.then}
                onChange={v => onChange({...step, then: v})}
                blocks={blocks}
                depth={depth + 1}
              />
              <ChildList
                label={L.otherwise}
                steps={step.else ?? []}
                onChange={v => onChange({...step, else: v})}
                blocks={blocks}
                depth={depth + 1}
              />
            </>
          ) : (
            <ChildList
              label={step.type === 'repeat' ? L.eachPass : L.forEachItem}
              steps={step.steps}
              onChange={v => onChange({...step, steps: v})}
              blocks={blocks}
              depth={depth + 1}
            />
          )}
        </View>
      )}
    </Card>
  );
};

const ChildList: React.FC<{
  label: string;
  steps: Step[];
  onChange: (s: Step[]) => void;
  blocks: string[];
  depth: number;
}> = ({label, steps, onChange, blocks, depth}) => {
  const theme = useTheme();
  return (
    <View style={[styles.child, {borderLeftColor: theme.colors.primary}]}>
      <Text variant="labelMedium" style={{color: theme.colors.primary}}>
        {label}
      </Text>
      <StepList
        steps={steps}
        onChange={onChange}
        blocks={blocks}
        depth={depth}
      />
    </View>
  );
};

/** An ordered list of steps with an Add button at the end. */
export const StepList: React.FC<{
  steps: Step[];
  onChange: (s: Step[]) => void;
  blocks: string[];
  depth?: number;
}> = ({steps, onChange, blocks, depth = 0}) => {
  const l10n = useContext(L10nContext);
  const [adding, setAdding] = useState(false);
  return (
    <View>
      {steps.map((s, i) => (
        <StepCard
          key={`${i}-${s.type}`}
          step={s}
          index={i}
          count={steps.length}
          depth={depth}
          blocks={blocks}
          onChange={next => onChange(steps.map((x, k) => (k === i ? next : x)))}
          onMove={to => {
            const next = [...steps];
            const [moved] = next.splice(i, 1);
            next.splice(to, 0, moved);
            onChange(next);
          }}
          onDuplicate={() => {
            const next = [...steps];
            next.splice(i + 1, 0, JSON.parse(JSON.stringify(s)));
            onChange(next);
          }}
          onDelete={() => onChange(steps.filter((_, k) => k !== i))}
        />
      ))}
      <Button
        compact
        mode="text"
        icon="plus-circle-outline"
        style={styles.left}
        onPress={() => setAdding(true)}>
        {l10n.afferent.stepForms.addStep}
      </Button>
      <AddStepDialog
        visible={adding}
        onDismiss={() => setAdding(false)}
        onPick={type => {
          onChange([...steps, newStep(type)]);
          setAdding(false);
        }}
      />
    </View>
  );
};

/** Every kind of step, grouped, with a line on what each does. */
const AddStepDialog: React.FC<{
  visible: boolean;
  onDismiss: () => void;
  onPick: (t: StepType) => void;
}> = ({visible, onDismiss, onPick}) => {
  const theme = useTheme();
  const l10n = useContext(L10nContext);
  const L = l10n.afferent.stepForms;
  const [filter, setFilter] = useState('');
  const types = Object.keys(STEP_INFO) as StepType[];
  const f = filter.trim().toLowerCase();
  return (
    <Portal>
      <Dialog visible={visible} onDismiss={onDismiss} style={styles.dialog}>
        <Dialog.Title>{L.addStepTitle}</Dialog.Title>
        <Dialog.ScrollArea style={styles.scrollArea}>
          <TextInput
            mode="outlined"
            dense
            placeholder={L.searchSteps}
            value={filter}
            onChangeText={setFilter}
            left={<TextInput.Icon icon="magnify" />}
            style={styles.search}
          />
          <ScrollView>
            {STEP_GROUPS.map(group => {
              const list = types.filter(
                type =>
                  STEP_INFO[type].group === group &&
                  (!f ||
                    `${stepText(l10n.afferent, type).label} ${stepText(l10n.afferent, type).summary}`
                      .toLowerCase()
                      .includes(f)),
              );
              if (!list.length) {
                return null;
              }
              const color = GROUP_COLORS[group];
              const g = groupText(l10n.afferent, group);
              return (
                <View key={group} style={styles.group}>
                  <Text variant="labelLarge">{g.name}</Text>
                  <Text
                    variant="bodySmall"
                    style={{color: theme.colors.onSurfaceVariant}}>
                    {g.help}
                  </Text>
                  {list.map(type => (
                    <TouchableRipple
                      key={type}
                      onPress={() => onPick(type)}
                      style={styles.pickRow}>
                      <View style={styles.head}>
                        <View
                          style={[
                            styles.badge,
                            {backgroundColor: theme.colors[color.container]},
                          ]}>
                          <Icon
                            source={STEP_INFO[type].icon}
                            size={18}
                            color={theme.colors[color.onContainer]}
                          />
                        </View>
                        <View style={styles.grow}>
                          <Text variant="bodyLarge">
                            {stepText(l10n.afferent, type).label}
                          </Text>
                          <Text
                            variant="bodySmall"
                            style={{color: theme.colors.onSurfaceVariant}}>
                            {stepText(l10n.afferent, type).summary}
                          </Text>
                        </View>
                      </View>
                    </TouchableRipple>
                  ))}
                </View>
              );
            })}
          </ScrollView>
        </Dialog.ScrollArea>
        <Dialog.Actions>
          <Button onPress={onDismiss}>{L.cancel}</Button>
        </Dialog.Actions>
      </Dialog>
    </Portal>
  );
};

const styles = StyleSheet.create({
  card: {marginTop: 8, overflow: 'hidden'},
  ripple: {borderRadius: 12},
  head: {flexDirection: 'row', alignItems: 'center', padding: 10, gap: 10},
  num: {width: 16, textAlign: 'right'},
  badge: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  grow: {flex: 1},
  body: {paddingHorizontal: 12, paddingBottom: 4},
  tools: {flexDirection: 'row', alignItems: 'center', marginTop: 4},
  children: {paddingHorizontal: 8, paddingBottom: 8},
  child: {borderLeftWidth: 3, paddingLeft: 8, marginTop: 6},
  sub: {borderWidth: 1, borderRadius: 8, padding: 8, marginTop: 8},
  row: {flexDirection: 'row', alignItems: 'center'},
  left: {alignSelf: 'flex-start', marginTop: 4},
  dialog: {maxHeight: '85%'},
  scrollArea: {paddingHorizontal: 12},
  search: {marginVertical: 8},
  group: {marginTop: 8, marginBottom: 4},
  pickRow: {borderRadius: 8},
  code: mono,
});
