import React, {useState, useEffect} from 'react';
import {StyleSheet, ScrollView, View, Alert} from 'react-native';
import {observer, Observer} from 'mobx-react';
import {List, Switch, Divider, TextInput, Button} from 'react-native-paper';
import {useTheme} from '../../hooks';
import {autonomyStore} from '../../store';

export const AutonomyScreen: React.FC = observer(() => {
  const theme = useTheme();
  const [proactivePrompt, setProactivePrompt] = useState(autonomyStore.proactivePrompt);

  useEffect(() => {
    setProactivePrompt(autonomyStore.proactivePrompt);
  }, [autonomyStore.proactivePrompt]);

  const handleSaveTextSettings = () => {
    autonomyStore.setProactivePrompt(proactivePrompt);
    Alert.alert('Success', 'Proactive Prompt Saved!');
  };

  return (
    <ScrollView style={[styles.container, {backgroundColor: theme.colors.surface}]}>
      <List.Section>
        <List.Subheader>General Autonomy</List.Subheader>
        <List.Item
          title="Enable Autonomy"
          description="Allow AI to take proactive actions and send multiple messages"
          right={() => (
            <Observer>
              {() => (
                <Switch
                  value={autonomyStore.enabled}
                  onValueChange={autonomyStore.setEnabled}
                />
              )}
            </Observer>
          )}
        />
        <Divider />

        <List.Subheader>Behavior & Worry Settings</List.Subheader>
        <List.Item
          title="Worry Mode"
          description="AI becomes protective and worrying about you"
          right={() => (
            <Observer>
              {() => (
                <Switch
                  value={autonomyStore.worryModeEnabled}
                  onValueChange={autonomyStore.setWorryModeEnabled}
                  disabled={!autonomyStore.enabled}
                />
              )}
            </Observer>
          )}
        />
        <Divider />

        <List.Subheader>Idle Behavior & Proactive Prompt</List.Subheader>
        <List.Item
          title="Idle Timer"
          description="AI checks on you if you're silent"
          right={() => (
            <Observer>
              {() => (
                <Switch
                  value={autonomyStore.idleTimerEnabled}
                  onValueChange={autonomyStore.setIdleTimerEnabled}
                  disabled={!autonomyStore.enabled}
                />
              )}
            </Observer>
          )}
        />
        <List.Item
          title="Progressive Worry"
          description="AI gets more worried over time if you don't reply"
          right={() => (
            <Observer>
              {() => (
                <Switch
                  value={autonomyStore.progressiveWorryEnabled}
                  onValueChange={autonomyStore.setProgressiveWorryEnabled}
                  disabled={!autonomyStore.idleTimerEnabled}
                />
              )}
            </Observer>
          )}
        />

        <View style={styles.inputContainer}>
          <TextInput
            label="Proactive Prompt"
            description="Instructions used when AI checks on you (applies to Buddy and Pals)"
            value={proactivePrompt}
            onChangeText={setProactivePrompt}
            mode="outlined"
            multiline
            numberOfLines={3}
            style={styles.input}
            disabled={!autonomyStore.enabled}
          />
          <Button
            mode="contained"
            onPress={handleSaveTextSettings}
            style={styles.saveButton}
            disabled={!autonomyStore.enabled}
          >
            Save Autonomy
          </Button>
        </View>
      </List.Section>
    </ScrollView>
  );
});

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  inputContainer: {
    paddingHorizontal: 16,
    paddingBottom: 16,
  },
  input: {
    marginBottom: 12,
  },
  saveButton: {
    marginTop: 4,
  },
});
