import React, {useContext} from 'react';
import {StyleSheet, View} from 'react-native';
import {observer} from 'mobx-react';
import {
  Button,
  IconButton,
  List,
  SegmentedButtons,
  Switch,
  Text,
} from 'react-native-paper';

import {useTheme} from '../../hooks';
import {InputSlider} from '../InputSlider';
import {DIAL_LIMIT, DialMode, DialTiming, steeringStore} from '../../store';
import type {BuiltDial, DialGroup} from '../../services/steering/builder';
import {L10nContext} from '../../utils';
import {t} from '../../locales';

type DialStrings = React.ContextType<typeof L10nContext>['afferent']['dials'];

const GROUPS: Array<{id: DialGroup; title: keyof DialStrings['groups']}> = [
  {id: 'paper', title: 'paper'},
  {id: 'chamber', title: 'chamber'},
  {id: 'feeling', title: 'feeling'},
  {id: 'behaviour', title: 'behaviour'},
  {id: 'custom', title: 'custom'},
];

const MODES: DialMode[] = ['add', 'clamp', 'remove'];

/** The chamber's ladder goes to 10x; its "1x" is a quarter of the model's signal. */
const CHAMBER_LIMIT = 10;

const qualityText = (s: DialStrings, q?: number) => {
  if (q === undefined) {
    return s.qualityControl;
  }
  const template =
    q >= 0.9 ? s.qualityStrong : q >= 0.75 ? s.qualityFair : s.qualityWeak;
  return t(template, {score: q.toFixed(2)});
};

const DialRow: React.FC<{modelId: string; dial: BuiltDial}> = observer(
  ({modelId, dial}) => {
    const theme = useTheme();
    const s = useContext(L10nContext).afferent.dials;
    const {value, mode} = steeringStore.settingFor(modelId, dial.id);
    const watched = steeringStore.watched.includes(dial.id);
    const strength = Math.abs(
      dial.ratio * value * (mode === 'add' ? steeringStore.master : 1),
    );

    return (
      <View style={styles.dial} testID={`dial-${dial.id}`}>
        <View style={styles.row}>
          <View style={styles.grow}>
            <Text variant="titleSmall">{steeringStore.nameOf(dial.id)}</Text>
            <Text
              variant="bodySmall"
              style={{color: theme.colors.onSurfaceVariant}}>
              {t(
                mode !== 'remove' && value !== 0 ? s.dialInfoPush : s.dialInfo,
                {
                  layer: dial.layer,
                  quality: qualityText(s, dial.quality),
                  percent: Math.round(strength * 100),
                },
              )}
            </Text>
          </View>
          <IconButton
            icon={watched ? 'eye' : 'eye-off-outline'}
            size={18}
            onPress={() => steeringStore.toggleWatched(dial.id)}
            accessibilityLabel={watched ? s.stopReading : s.startReading}
            testID={`dial-watch-${dial.id}`}
          />
          <Button
            compact
            mode={mode === 'add' ? 'text' : 'contained-tonal'}
            onPress={() =>
              steeringStore.setDial(modelId, dial.id, {
                mode: MODES[(MODES.indexOf(mode) + 1) % MODES.length],
              })
            }
            testID={`dial-mode-${dial.id}`}>
            {s.modes[mode]}
          </Button>
        </View>
        {mode !== 'add' && (
          <Text
            variant="bodySmall"
            style={{color: theme.colors.onSurfaceVariant}}>
            {s.modeHelp[mode]}
          </Text>
        )}
        {mode !== 'remove' && (
          <InputSlider
            testID={`dial-slider-${dial.id}`}
            value={value}
            min={dial.group === 'chamber' ? -CHAMBER_LIMIT : -DIAL_LIMIT}
            max={dial.group === 'chamber' ? CHAMBER_LIMIT : DIAL_LIMIT}
            step={0.1}
            precision={2}
            debounceMs={150}
            onValueChange={next =>
              steeringStore.setDial(modelId, dial.id, {value: next})
            }
          />
        )}
        {mode === 'add' && strength > 1.2 && (
          <Text variant="bodySmall" style={{color: theme.colors.error}}>
            {s.tooStrong}
          </Text>
        )}
      </View>
    );
  },
);

/** Every dial of one model, with the master controls on top. */
export const DialControls: React.FC<{modelId: string}> = observer(
  ({modelId}) => {
    const theme = useTheme();
    const s = useContext(L10nContext).afferent.dials;
    const dials = steeringStore.dialsFor(modelId);
    const active = steeringStore.activeCount(modelId);
    const [open, setOpen] = React.useState<DialGroup | null>('paper');

    return (
      <View>
        <View style={styles.row}>
          <Text variant="titleMedium" style={styles.grow}>
            {active === 0
              ? s.noneOn
              : t(active === 1 ? s.onOne : s.onMany, {count: active})}
          </Text>
          <Button
            mode="outlined"
            compact
            disabled={active === 0}
            onPress={() => steeringStore.allOff(modelId)}
            testID="dials-all-off">
            {s.allOff}
          </Button>
          <Switch
            value={steeringStore.enabled}
            onValueChange={steeringStore.setEnabled}
            style={styles.switch}
            testID="dials-enabled"
          />
        </View>

        <InputSlider
          testID="dials-master"
          label={s.masterLabel}
          labelVariant="labelLarge"
          description={s.masterHelp}
          value={steeringStore.master}
          min={0}
          max={2}
          step={0.05}
          precision={2}
          onValueChange={steeringStore.setMaster}
        />

        <Text variant="labelLarge" style={styles.heading}>
          {s.appliesTo}
        </Text>
        <SegmentedButtons
          value={steeringStore.timing}
          onValueChange={v => steeringStore.setTiming(v as DialTiming)}
          buttons={[
            {value: 'new', label: s.timingNew, testID: 'timing-new'},
            {
              value: 'whole',
              label: s.timingWhole,
              testID: 'timing-whole',
            },
          ]}
        />
        <Text
          variant="bodySmall"
          style={[styles.note, {color: theme.colors.onSurfaceVariant}]}>
          {steeringStore.timing === 'new' ? s.timingNewHelp : s.timingWholeHelp}
        </Text>

        {GROUPS.map(({id, title}) => {
          const members = dials.filter(d => d.group === id);
          if (members.length === 0) {
            return null;
          }
          return (
            <List.Accordion
              key={id}
              title={t(s.groupTitle, {
                title: s.groups[title],
                count: members.length,
              })}
              expanded={open === id}
              onPress={() => setOpen(open === id ? null : id)}
              style={styles.accordion}
              testID={`dial-group-${id}`}>
              <View>
                {members.map(dial => (
                  <DialRow key={dial.id} modelId={modelId} dial={dial} />
                ))}
              </View>
            </List.Accordion>
          );
        })}
      </View>
    );
  },
);

const styles = StyleSheet.create({
  row: {flexDirection: 'row', alignItems: 'center'},
  grow: {flex: 1},
  switch: {marginLeft: 12},
  heading: {marginTop: 12, marginBottom: 6},
  note: {marginTop: 6, marginBottom: 8},
  accordion: {paddingHorizontal: 0, backgroundColor: 'transparent'},
  dial: {paddingVertical: 8},
});
