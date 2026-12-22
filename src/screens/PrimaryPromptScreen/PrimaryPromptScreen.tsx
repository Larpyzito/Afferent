import React, {useState} from 'react';
import {
  View,
  StyleSheet,
  Alert,
  ScrollView,
} from 'react-native';
import {observer} from 'mobx-react-lite';
import {TextInput, Button, List, Switch} from 'react-native-paper';

import {useTheme} from '../../hooks';
import {userStore} from '../../store';

export const PrimaryPromptScreen: React.FC = observer(() => {
  const theme = useTheme();
  const [prompt, setPrompt] = useState(userStore.primaryPrompt);

  const handleSave = () => {
    userStore.setPrimaryPrompt(prompt);
    Alert.alert('Success', 'Model Settings Saved!');
  };

  return (
    <ScrollView style={[styles.container, {backgroundColor: theme.colors.surface}]}>
      <View style={styles.form}>
        <TextInput
          label="Primary Prompt"
          placeholder="Enter the system directives for generic models here. This prompt will be used for all non-Pal models in the Chat section."
          value={prompt}
          onChangeText={setPrompt}
          mode="outlined"
          multiline
          numberOfLines={25}
          style={styles.input}
        />

        <List.Item
          title="Clean prompts"
          description="Send only your own prompt. When off, the app adds hidden rules about identity, style and the user, plus Knowledge and Autonomy instructions. Those rules tell the model it has real feelings, which skews any test of the feeling dials."
          descriptionNumberOfLines={8}
          style={styles.option}
          right={() => (
            <Switch
              testID="clean-prompts-switch"
              value={userStore.hiddenPromptMode === 'clean'}
              onValueChange={on =>
                userStore.setHiddenPromptMode(on ? 'clean' : 'full')
              }
            />
          )}
        />

        <Button
          mode="contained"
          onPress={handleSave}
          style={styles.saveButton}
        >
          Save
        </Button>
      </View>
    </ScrollView>
  );
});

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  form: {
    padding: 20,
  },
  input: {
    marginBottom: 20,
    minHeight: 600,
  },
  option: {
    paddingHorizontal: 0,
  },
  saveButton: {
    marginTop: 10,
  },
});
