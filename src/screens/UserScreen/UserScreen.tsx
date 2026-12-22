import React, {useContext, useState} from 'react';
import {
  View,
  StyleSheet,
  TouchableOpacity,
  Image,
  Alert,
  ScrollView,
} from 'react-native';
import {observer} from 'mobx-react-lite';
import {TextInput, Button, Avatar, IconButton} from 'react-native-paper';
import {launchImageLibrary} from 'react-native-image-picker';

import {useTheme} from '../../hooks';
import {userStore} from '../../store';
import {L10nContext} from '../../utils';

export const UserScreen: React.FC = observer(() => {
  const theme = useTheme();
  const l10n = useContext(L10nContext);
  const [name, setName] = useState(userStore.userName);
  const [description, setDescription] = useState(userStore.userDescription);

  const handlePickImage = async () => {
    try {
      const result = await launchImageLibrary({
        mediaType: 'photo',
        quality: 0.8,
      });

      if (result.assets && result.assets.length > 0 && result.assets[0].uri) {
        userStore.setUserAvatar(result.assets[0].uri);
      }
    } catch (error) {
      console.error('Error picking user image:', error);
      Alert.alert('Error', 'Failed to pick image');
    }
  };

  const handleSave = () => {
    userStore.setUserName(name);
    userStore.setUserDescription(description);
    Alert.alert('Success', 'Profile updated');
  };

  return (
    <ScrollView style={[styles.container, {backgroundColor: theme.colors.surface}]}>
      <View style={styles.avatarSection}>
        <TouchableOpacity onPress={handlePickImage}>
          {userStore.userAvatar ? (
            <Avatar.Image size={120} source={{uri: userStore.userAvatar}} />
          ) : (
            <Avatar.Text size={120} label={name.charAt(0).toUpperCase() || 'U'} />
          )}
          <View style={[styles.editIconContainer, {backgroundColor: theme.colors.primary}]}>
            <IconButton icon="camera" iconColor="white" size={20} />
          </View>
        </TouchableOpacity>
      </View>

      <View style={styles.form}>
        <TextInput
          label="Name"
          placeholder="Username"
          value={name}
          onChangeText={setName}
          mode="outlined"
          style={styles.input}
        />

        <TextInput
          label="User Description"
          placeholder="e.g. name, gender, preferences..."
          value={description}
          onChangeText={setDescription}
          mode="outlined"
          multiline
          numberOfLines={4}
          style={styles.input}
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
  avatarSection: {
    alignItems: 'center',
    marginTop: 40,
    marginBottom: 30,
  },
  editIconContainer: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    borderRadius: 20,
    elevation: 4,
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 2},
    shadowOpacity: 0.25,
    shadowRadius: 3.84,
  },
  form: {
    paddingHorizontal: 20,
  },
  input: {
    marginBottom: 20,
  },
  saveButton: {
    marginTop: 10,
  },
});
