import React, {useState} from 'react';
import {StyleSheet, View} from 'react-native';
import {observer} from 'mobx-react';
import {Button, Card, Switch, Text} from 'react-native-paper';

import {modelStore, steeringStore} from '../../store';
import {activateKeepAwake, deactivateKeepAwake} from '../../utils/keepAwake';

const round = (x: number) => x.toFixed(1);

/** One-tap speed and memory settings. */
export const SpeedCard: React.FC = observer(() => {
  const [status, setStatus] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const {flash_attn_type, cache_type_v} = modelStore.contextInitParams;
  const compact = flash_attn_type !== 'off' && cache_type_v === 'q8_0';

  const tune = async () => {
    setBusy(true);
    try {
      activateKeepAwake();
      const r = await modelStore.autoTuneThreads((step, total) =>
        setStatus([`Testing ${step} of ${total}…`]),
      );
      setStatus([
        `Fastest: ${r.write} threads for writing, ${r.read} for reading. Saved.`,
        ...r.results.map(
          x =>
            `${x.threads} threads: writes ${round(x.write)}, reads ${round(x.read)} tokens per second`,
        ),
      ]);
    } catch (error) {
      setStatus([(error as Error).message]);
    } finally {
      deactivateKeepAwake();
      setBusy(false);
    }
  };

  return (
    <Card elevation={0} style={styles.card}>
      <Card.Title title="Speed and memory" />
      <Card.Content>
        <Text variant="bodySmall">
          Finds the fastest thread counts for this phone with the loaded model.
          It takes a few minutes. Run it while the phone is cool.
        </Text>
        <Button
          mode="contained-tonal"
          style={styles.gap}
          loading={busy}
          disabled={
            busy ||
            !modelStore.context ||
            modelStore.inferencing ||
            !!steeringStore.building ||
            steeringStore.labRunning
          }
          onPress={tune}
          testID="auto-tune">
          {modelStore.context ? 'Auto-tune' : 'Load a model to auto-tune'}
        </Button>
        {status.map(line => (
          <Text key={line} variant="bodySmall" style={styles.gap}>
            {line}
          </Text>
        ))}
        <View style={styles.row}>
          <View style={styles.grow}>
            <Text variant="titleMedium">Smaller chat memory</Text>
            <Text variant="bodySmall">
              Stores the conversation in 8 bits instead of 16, with flash
              attention. Helps larger models fit. Applies the next time a model
              loads.
            </Text>
          </View>
          <Switch
            value={compact}
            onValueChange={modelStore.setCompactCache}
            testID="compact-cache"
          />
        </View>
      </Card.Content>
    </Card>
  );
});

const styles = StyleSheet.create({
  card: {marginVertical: 8},
  gap: {marginTop: 8},
  row: {flexDirection: 'row', alignItems: 'center', marginTop: 16},
  grow: {flex: 1, marginRight: 12},
});
