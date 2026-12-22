// The Dials screen on the desktop: the phone's own cards, which run the same dial store
// and dial recipes against the PC engine. The pal hidden-prompt card waits for chat.
import React from 'react';
import {ScrollView, StyleSheet} from 'react-native';
import {observer} from 'mobx-react';
import {Card, Text} from 'react-native-paper';

import {BuildCard, CustomCard, LogCard, PresetsCard} from '../../../src/screens/DialsScreen/DialsScreen';
import {DialControls} from '../../../src/components/DialControls/DialControls';
import {LoraControls} from '../../../src/components/DialControls/LoraControls';
import {steeringStore} from '../../../src/store/SteeringStore';
import {useTheme} from './shims/hooks';
import {modelStore} from './stores';

export const DialsPage: React.FC = observer(() => {
  const theme = useTheme();
  const modelId = modelStore.activeModelId;
  const ready = modelId && steeringStore.dialsFor(modelId).length > 0;
  return (
    <ScrollView style={{backgroundColor: theme.colors.surface}} contentContainerStyle={styles.content}>
      <Text variant="headlineSmall" style={styles.title}>
        Dials
      </Text>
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
      <CustomCard />
      <LogCard />
    </ScrollView>
  );
});

const styles = StyleSheet.create({
  content: {padding: 24, paddingBottom: 48, maxWidth: 860, width: '100%' as unknown as number, alignSelf: 'center'},
  title: {marginBottom: 16},
  card: {marginBottom: 16},
});
