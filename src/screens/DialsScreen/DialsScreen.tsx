import React, {useContext, useState} from 'react';
import {Alert, ScrollView, StyleSheet, View} from 'react-native';
import {observer} from 'mobx-react';
import {
  Button,
  Card,
  IconButton,
  ProgressBar,
  Switch,
  Text,
  TextInput,
} from 'react-native-paper';
import {useNavigation} from '@react-navigation/native';

import {useTheme} from '../../hooks';
import {DialControls, LoraControls, Menu} from '../../components';
import {modelStore, palStore, steeringStore, userStore} from '../../store';
import {ROUTES} from '../../utils/navigationConstants';
import {shareTextFile} from '../../utils/exportUtils';
import {activateKeepAwake, deactivateKeepAwake} from '../../utils/keepAwake';
import {L10nContext} from '../../utils';
import {t} from '../../locales';

const lines = (text: string) =>
  text
    .split('\n')
    .map(l => l.trim())
    .filter(Boolean);

const MIN_SENTENCES = 5;

export const BuildCard: React.FC = observer(() => {
  const l10n = useContext(L10nContext);
  const s = l10n.afferent.dials;
  const model = modelStore.activeModel;
  const context = modelStore.context;
  const built = model && steeringStore.models[model.id];
  const building = steeringStore.building;

  const build = async () => {
    if (!model || !context) {
      return;
    }
    const keepLoaded = 'dials';
    modelStore.disableAutoRelease(keepLoaded);
    try {
      activateKeepAwake();
      await steeringStore.buildAll(context, model.id, model.name);
    } catch (error) {
      Alert.alert(s.buildFailed, (error as Error).message);
    } finally {
      deactivateKeepAwake();
      modelStore.enableAutoRelease(keepLoaded);
    }
  };

  return (
    <Card mode="outlined" style={styles.card}>
      <Card.Content>
        <Text variant="titleMedium">{model?.name ?? s.noModelLoaded}</Text>
        {building ? (
          <>
            <Text variant="bodyMedium" style={styles.gap}>
              {t(s.measuring, {
                // The store names its stages in English; your own dials keep their names.
                stage:
                  (s.buildStages as Record<string, string>)[building.stage] ??
                  building.stage,
                percent: Math.round(building.fraction * 100),
              })}
            </Text>
            <ProgressBar progress={building.fraction} style={styles.gap} />
            <Text variant="bodySmall" style={styles.gap}>
              {s.keepOpen}
            </Text>
            <Button
              onPress={() => context && steeringStore.cancelBuild(context)}>
              {s.cancel}
            </Button>
          </>
        ) : (
          <>
            <Text variant="bodyMedium" style={styles.gap}>
              {!context
                ? s.loadModelFirst
                : built
                  ? t(s.builtSummary, {
                      count: built.dials.length,
                      date: new Date(built.builtAt).toLocaleDateString(),
                      layer: built.extractLayer,
                    })
                  : s.buildExplanation}
            </Text>
            <Button
              mode={built ? 'outlined' : 'contained'}
              disabled={!context || modelStore.inferencing}
              onPress={build}
              style={styles.gap}
              testID="build-dials">
              {built ? s.buildAgain : s.buildButton}
            </Button>
          </>
        )}
      </Card.Content>
    </Card>
  );
});

export const PresetsCard: React.FC<{modelId: string}> = observer(({modelId}) => {
  const l10n = useContext(L10nContext);
  const s = l10n.afferent.dials;
  const [name, setName] = useState('');
  const [palMenu, setPalMenu] = useState<string | null>(null);
  const {presets} = steeringStore;

  return (
    <Card mode="outlined" style={styles.card}>
      <Card.Content>
        <Text variant="titleMedium">{s.presetsTitle}</Text>
        <Text variant="bodySmall" style={styles.gap}>
          {s.presetsHelp}
        </Text>
        <View style={styles.row}>
          <TextInput
            mode="outlined"
            dense
            placeholder={s.presetNamePlaceholder}
            value={name}
            onChangeText={setName}
            style={styles.grow}
            testID="preset-name"
          />
          <Button
            disabled={!name.trim() || steeringStore.activeCount(modelId) === 0}
            onPress={() => {
              steeringStore.savePreset(name.trim(), modelId);
              setName('');
            }}
            testID="preset-save">
            {s.save}
          </Button>
        </View>
        {presets.map(p => (
          <View key={p.id} style={styles.row}>
            <View style={styles.grow}>
              <Text variant="bodyLarge">{p.name}</Text>
              <Text variant="bodySmall">
                {Object.entries(p.settings)
                  .map(([id, setting]) =>
                    setting.mode === 'remove'
                      ? t(s.presetDialRemoved, {
                          name: steeringStore.nameOf(id),
                        })
                      : t(s.presetDialValue, {
                          name: steeringStore.nameOf(id),
                          value: setting.value,
                        }),
                  )
                  .join(s.listSeparator)}
              </Text>
            </View>
            <Button
              compact
              onPress={() => steeringStore.loadPreset(p.id, modelId)}>
              {s.load}
            </Button>
            <IconButton
              icon="delete-outline"
              size={20}
              accessibilityLabel={t(s.deleteItem, {name: p.name})}
              onPress={() => steeringStore.deletePreset(p.id)}
            />
          </View>
        ))}

        {presets.length > 0 && palStore.pals.length > 0 && (
          <>
            <Text variant="labelLarge" style={styles.heading}>
              {s.palsHeading}
            </Text>
            {palStore.pals.map(pal => (
              <View key={pal.id} style={styles.row}>
                <Text variant="bodyMedium" style={styles.grow}>
                  {pal.name}
                </Text>
                <Menu
                  visible={palMenu === pal.id}
                  onDismiss={() => setPalMenu(null)}
                  anchor={
                    <Button compact onPress={() => setPalMenu(pal.id)}>
                      {steeringStore.presetForPal(pal.id)?.name ??
                        s.followSliders}
                    </Button>
                  }>
                  {[{id: undefined, name: s.followSliders}, ...presets].map(
                    p => (
                      <Menu.Item
                        key={p.id ?? 'none'}
                        label={p.name}
                        onPress={() => {
                          steeringStore.setPalPreset(pal.id, p.id);
                          setPalMenu(null);
                        }}
                      />
                    ),
                  )}
                </Menu>
              </View>
            ))}
          </>
        )}
      </Card.Content>
    </Card>
  );
});

export const PromptCard: React.FC = observer(() => {
  const l10n = useContext(L10nContext);
  const s = l10n.afferent.dials;
  return (
    <Card mode="outlined" style={styles.card}>
      <Card.Content>
        <View style={styles.row}>
          <Text variant="titleMedium" style={styles.grow}>
            {s.cleanPromptsTitle}
          </Text>
          <Switch
            value={userStore.hiddenPromptMode === 'clean'}
            onValueChange={on =>
              userStore.setHiddenPromptMode(on ? 'clean' : 'full')
            }
          />
        </View>
        <Text variant="bodySmall" style={styles.gap}>
          {s.cleanPromptsHelp}
        </Text>
        {palStore.pals.map(pal => {
          const own = userStore.palHiddenPromptModes[pal.id];
          return (
            <View key={pal.id} style={styles.row}>
              <Text variant="bodyMedium" style={styles.grow}>
                {pal.name}
              </Text>
              <Button
                compact
                onPress={() =>
                  userStore.setPalHiddenPromptMode(
                    pal.id,
                    own === undefined
                      ? 'clean'
                      : own === 'clean'
                        ? 'full'
                        : undefined,
                  )
                }>
                {own === undefined
                  ? s.promptSameAsAbove
                  : own === 'clean'
                    ? s.promptAlwaysClean
                    : s.promptAlwaysFull}
              </Button>
            </View>
          );
        })}
      </Card.Content>
    </Card>
  );
});

export const CustomCard: React.FC = observer(() => {
  const l10n = useContext(L10nContext);
  const s = l10n.afferent.dials;
  const [name, setName] = useState('');
  const [more, setMore] = useState('');
  const [less, setLess] = useState('');
  const model = modelStore.activeModel;
  const context = modelStore.context;
  const positive = lines(more);
  const baseline = lines(less);
  const valid =
    name.trim() &&
    positive.length >= MIN_SENTENCES &&
    (baseline.length === 0 || baseline.length >= MIN_SENTENCES);

  const run = async (job: () => Promise<void>) => {
    modelStore.disableAutoRelease('dials');
    try {
      await job();
    } catch (error) {
      Alert.alert(s.customBuildFailed, (error as Error).message);
    } finally {
      modelStore.enableAutoRelease('dials');
    }
  };

  return (
    <Card mode="outlined" style={styles.card}>
      <Card.Content>
        <Text variant="titleMedium">{s.customTitle}</Text>
        <Text variant="bodySmall" style={styles.gap}>
          {t(s.customHelp, {min: MIN_SENTENCES})}
        </Text>
        <TextInput
          mode="outlined"
          dense
          label={s.customName}
          value={name}
          onChangeText={setName}
          testID="custom-name"
        />
        <TextInput
          mode="outlined"
          label={t(s.customPositive, {count: positive.length})}
          value={more}
          onChangeText={setMore}
          multiline
          numberOfLines={5}
          style={styles.gap}
          testID="custom-positive"
        />
        <TextInput
          mode="outlined"
          label={t(s.customBaseline, {count: baseline.length})}
          value={less}
          onChangeText={setLess}
          multiline
          numberOfLines={5}
          style={styles.gap}
          testID="custom-baseline"
        />
        <Button
          mode="contained-tonal"
          style={styles.gap}
          disabled={
            !valid || !!steeringStore.building || modelStore.inferencing
          }
          onPress={() =>
            run(async () => {
              await steeringStore.addCustomDial(
                name.trim(),
                positive,
                baseline,
                context,
                model?.id,
                model?.name,
              );
              setName('');
              setMore('');
              setLess('');
            })
          }
          testID="custom-save">
          {s.saveDial}
        </Button>
        {steeringStore.customDials.map(d => {
          const ready =
            model && steeringStore.dialsFor(model.id).some(b => b.id === d.id);
          return (
            <View key={d.id} style={styles.row}>
              <Text variant="bodyLarge" style={styles.grow}>
                {d.name}
              </Text>
              {!ready && model && context && steeringStore.models[model.id] && (
                <Button
                  compact
                  disabled={!!steeringStore.building}
                  onPress={() =>
                    run(() =>
                      steeringStore.buildCustom(
                        d,
                        context,
                        model.id,
                        model.name,
                      ),
                    )
                  }>
                  {s.build}
                </Button>
              )}
              <IconButton
                icon="delete-outline"
                size={20}
                accessibilityLabel={t(s.deleteItem, {name: d.name})}
                onPress={() => steeringStore.deleteCustomDial(d.id)}
              />
            </View>
          );
        })}
      </Card.Content>
    </Card>
  );
});

export const LogCard: React.FC = observer(() => {
  const l10n = useContext(L10nContext);
  const s = l10n.afferent.dials;
  return (
    <Card mode="outlined" style={styles.card}>
      <Card.Content>
        <View style={styles.row}>
          <Text variant="titleMedium" style={styles.grow}>
            {s.logTitle}
          </Text>
          <Switch
            value={steeringStore.logging}
            onValueChange={steeringStore.setLogging}
          />
        </View>
        <Text variant="bodySmall" style={styles.gap}>
          {t(steeringStore.logCount === 1 ? s.logHelpOne : s.logHelpMany, {
            count: steeringStore.logCount,
          })}
        </Text>
        <View style={styles.row}>
          <Button
            disabled={steeringStore.logCount === 0}
            onPress={async () =>
              shareTextFile(
                await steeringStore.logAsCsv(),
                `dial_log_${Date.now()}.csv`,
                'text/csv',
              )
            }>
            {s.exportCsv}
          </Button>
          <Button
            disabled={steeringStore.logCount === 0}
            onPress={async () =>
              shareTextFile(
                JSON.stringify(await steeringStore.readLog(), null, 2),
                `dial_log_${Date.now()}.json`,
              )
            }>
            {s.exportJson}
          </Button>
          <Button
            disabled={steeringStore.logCount === 0}
            onPress={() =>
              Alert.alert(s.clearLogTitle, s.clearLogMessage, [
                {text: s.cancel, style: 'cancel'},
                {
                  text: s.clear,
                  style: 'destructive',
                  onPress: () => steeringStore.clearLog(),
                },
              ])
            }>
            {s.clear}
          </Button>
        </View>
      </Card.Content>
    </Card>
  );
});

export const DialsScreen: React.FC = observer(() => {
  const theme = useTheme();
  const navigation = useNavigation<any>();
  const l10n = useContext(L10nContext);
  const modelId = modelStore.activeModelId;
  const ready = modelId && steeringStore.dialsFor(modelId).length > 0;

  return (
    <ScrollView
      style={{backgroundColor: theme.colors.surface}}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      testID="dials-screen">
      <BuildCard />
      {ready && !steeringStore.building && (
        <>
          <Card mode="outlined" style={styles.card}>
            <Card.Content>
              <DialControls modelId={modelId} />
            </Card.Content>
          </Card>
          <PresetsCard modelId={modelId} />
        </>
      )}
      {modelId && (
        <Card mode="outlined" style={styles.card}>
          <Card.Content>
            <LoraControls modelId={modelId} manage />
          </Card.Content>
        </Card>
      )}
      <PromptCard />
      <CustomCard />
      <LogCard />
      <Button
        mode="outlined"
        onPress={() => navigation.navigate(ROUTES.LAB)}
        testID="open-lab">
        {l10n.afferent.dials.openLab}
      </Button>
    </ScrollView>
  );
});

const styles = StyleSheet.create({
  content: {padding: 16, paddingBottom: 48},
  card: {marginBottom: 16},
  gap: {marginTop: 8},
  heading: {marginTop: 16},
  row: {flexDirection: 'row', alignItems: 'center', marginTop: 4},
  grow: {flex: 1},
});
