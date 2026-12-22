import React, {useContext} from 'react';
import {Alert, Platform, StyleSheet, View} from 'react-native';
import {observer} from 'mobx-react';
import {Button, IconButton, Switch, Text} from 'react-native-paper';
import {pick, types} from '@react-native-documents/picker';

import {useTheme} from '../../hooks';
import {InputSlider} from '../InputSlider';
import {LORA_LIMIT, steeringStore} from '../../store';
import {L10nContext} from '../../utils';
import {t} from '../../locales';

interface Props {
  modelId: string;
  /** Shows the buttons to add and delete adapter files. */
  manage?: boolean;
}

/** Strength sliders for the LoRA adapters of one model. */
export const LoraControls: React.FC<Props> = observer(({modelId, manage}) => {
  const theme = useTheme();
  const s = useContext(L10nContext).afferent.dials;
  const loras = steeringStore.lorasFor(modelId);
  const [adding, setAdding] = React.useState(false);

  const add = async () => {
    try {
      const [file] = await pick({
        type: Platform.OS === 'ios' ? 'public.data' : types.allFiles,
      });
      if (!file) {
        return;
      }
      const name = file.name || file.uri.split('/').pop() || 'adapter.gguf';
      if (!name.toLowerCase().endsWith('.gguf')) {
        Alert.alert(s.loraNotGgufTitle, s.loraNotGgufMessage);
        return;
      }
      setAdding(true);
      await steeringStore.addLora(modelId, file.uri, name);
    } catch (error) {
      const message = (error as Error)?.message ?? String(error);
      if (!/cancel/i.test(message)) {
        Alert.alert(s.loraAddFailed, message);
      }
    } finally {
      setAdding(false);
    }
  };

  if (!manage && loras.length === 0) {
    return null;
  }

  return (
    <View style={styles.container}>
      <Text variant="titleMedium">{s.loraTitle}</Text>
      <Text
        variant="bodySmall"
        style={[styles.note, {color: theme.colors.onSurfaceVariant}]}>
        {s.loraHelp}
      </Text>

      {loras.map(lora => (
        <View key={lora.id} style={styles.lora} testID={`lora-${lora.id}`}>
          <View style={styles.row}>
            <Text variant="titleSmall" style={styles.grow} numberOfLines={2}>
              {lora.name}
            </Text>
            <Switch
              value={lora.enabled}
              onValueChange={enabled =>
                steeringStore.setLora(modelId, lora.id, {enabled})
              }
              testID={`lora-enabled-${lora.id}`}
            />
            {manage && (
              <IconButton
                icon="delete-outline"
                size={20}
                accessibilityLabel={t(s.deleteItem, {name: lora.name})}
                onPress={() =>
                  Alert.alert(
                    t(s.loraDeleteTitle, {name: lora.name}),
                    s.loraDeleteMessage,
                    [
                      {text: s.cancel, style: 'cancel'},
                      {
                        text: s.delete,
                        style: 'destructive',
                        onPress: () =>
                          steeringStore.removeLora(modelId, lora.id),
                      },
                    ],
                  )
                }
              />
            )}
          </View>
          <InputSlider
            testID={`lora-scale-${lora.id}`}
            value={lora.scale}
            min={-LORA_LIMIT}
            max={LORA_LIMIT}
            step={0.05}
            precision={2}
            debounceMs={150}
            disabled={!lora.enabled}
            onValueChange={scale =>
              steeringStore.setLora(modelId, lora.id, {scale})
            }
          />
        </View>
      ))}

      {manage && (
        <Button
          mode="outlined"
          icon="plus"
          loading={adding}
          disabled={adding}
          onPress={add}
          style={styles.note}
          testID="lora-add">
          {s.loraAdd}
        </Button>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  container: {marginTop: 8},
  note: {marginTop: 6, marginBottom: 6},
  lora: {paddingVertical: 6},
  row: {flexDirection: 'row', alignItems: 'center'},
  grow: {flex: 1},
});
