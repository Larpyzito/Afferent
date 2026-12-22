import React, {useContext} from 'react';
import {StyleSheet} from 'react-native';
import {observer} from 'mobx-react';
import {Button, Text} from 'react-native-paper';

import {Sheet} from '../Sheet';
import {DialControls} from './DialControls';
import {LoraControls} from './LoraControls';
import {
  chatSessionStore,
  modelStore,
  palStore,
  steeringStore,
} from '../../store';
import {L10nContext} from '../../utils';
import {t} from '../../locales';

interface Props {
  isVisible: boolean;
  onClose: () => void;
  /** Opens the full Dials screen. */
  onOpenScreen: () => void;
}

/** The dials, reachable without leaving the chat. */
export const DialsSheet: React.FC<Props> = observer(
  ({isVisible, onClose, onOpenScreen}) => {
    const s = useContext(L10nContext).afferent.dials;
    const modelId = modelStore.activeModelId;
    const palId = chatSessionStore.activePalId;
    const preset = steeringStore.presetForPal(palId);
    const ready = modelId && steeringStore.dialsFor(modelId).length > 0;

    return (
      <Sheet
        title={s.title}
        isVisible={isVisible}
        onClose={onClose}
        displayFullHeight>
        <Sheet.ScrollView contentContainerStyle={styles.content}>
          {preset && (
            <Text variant="bodyMedium" style={styles.note}>
              {t(s.palUsesPreset, {
                pal: palStore.pals.find(p => p.id === palId)?.name ?? s.thisPal,
                preset: preset.name,
              })}
            </Text>
          )}
          {ready ? (
            <DialControls modelId={modelId} />
          ) : (
            <Text variant="bodyMedium" style={styles.note}>
              {modelId ? s.noDialsYet : s.loadModelShort}
            </Text>
          )}
          {modelId && <LoraControls modelId={modelId} />}
          <Button mode="outlined" onPress={onOpenScreen} style={styles.button}>
            {s.openScreen}
          </Button>
        </Sheet.ScrollView>
      </Sheet>
    );
  },
);

const styles = StyleSheet.create({
  content: {padding: 16, paddingBottom: 40},
  note: {marginBottom: 12},
  button: {marginTop: 16},
});
