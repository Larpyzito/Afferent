import React, {useState, useEffect, useContext} from 'react';
import {
  View,
  StyleSheet,
  FlatList,
  Alert,
  ScrollView,
  Dimensions,
} from 'react-native';
import {observer} from 'mobx-react-lite';
import {
  Text,
  Button,
  List,
  IconButton,
  TextInput,
  Portal,
  Dialog,
  Menu,
} from 'react-native-paper';
import {pick, types} from '@react-native-documents/picker';
import * as RNFS from '@dr.pogodin/react-native-fs';

import {useTheme} from '../../hooks';
import {modelStore, knowledgeStore, Knowledge} from '../../store';
import {L10nContext} from '../../utils';
import {PlusIcon, PencilLineIcon, TrashIcon} from '../../assets/icons';

export const KnowledgeScreen: React.FC = observer(() => {
  const theme = useTheme();
  const l10n = useContext(L10nContext);

  // All downloaded models show up as tabs/buttons
  const downloadedModels = modelStore.models.filter(m => m.isDownloaded);
  const activeModelId = modelStore.activeModel?.id;

  const [selectedModelId, setSelectedModelId] = useState<string | null>(null);

  const [dialogVisible, setDialogVisible] = useState(false);
  const [plusMenuVisible, setPlusMenuVisible] = useState(false);
  const [editingItem, setEditingItem] = useState<Knowledge | null>(null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [expandedItems, setExpandedItems] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (selectedModelId) {
      knowledgeStore.loadKnowledgeForModel(selectedModelId);
    }
  }, [selectedModelId]);

  const selectedModel = downloadedModels.find(m => m.id === selectedModelId);
  const isSelectedModelActive = activeModelId === selectedModelId;

  const toggleExpand = (id: string) => {
    setExpandedItems(prev => ({...prev, [id]: !prev[id]}));
  };

  const handleWriteKnowledge = () => {
    setPlusMenuVisible(false);
    setEditingItem(null);
    setTitle('');
    setContent('');
    setDialogVisible(true);
  };

  const handleEditKnowledge = (item: Knowledge) => {
    setEditingItem(item);
    setTitle(item.title);
    setContent(item.content);
    setDialogVisible(true);
  };

  const handleSave = async () => {
    if (!selectedModelId || !title.trim() || !content.trim()) return;

    try {
      if (editingItem) {
        await knowledgeStore.updateKnowledge(selectedModelId, editingItem.id, {
          title,
          content,
        });
      } else {
        await knowledgeStore.addKnowledge({
          modelId: selectedModelId,
          title,
          content,
          type: 'text',
        });
      }
      setDialogVisible(false);
    } catch (error) {
      Alert.alert('Error', 'Failed to save knowledge');
    }
  };

  const handleDelete = (item: Knowledge) => {
    Alert.alert('Delete Knowledge', `Are you sure you want to delete "${item.title}"?`, [
      {text: 'Cancel', style: 'cancel'},
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => selectedModelId && knowledgeStore.deleteKnowledge(selectedModelId, item.id),
      },
    ]);
  };

  const handleUploadFile = async () => {
    setPlusMenuVisible(false);
    if (!selectedModelId) return;

    try {
      const result = await pick({
        type: [types.plainText, types.pdf],
      });

      if (result && result.length > 0) {
        const file = result[0];
        const fileContent = await RNFS.readFile(file.uri, 'utf8');

        await knowledgeStore.addKnowledge({
          modelId: selectedModelId,
          title: file.name || 'Uploaded File',
          content: fileContent,
          type: 'file',
          fileName: file.name || undefined,
        });
      }
    } catch (error) {
      if (error instanceof Error && error.message.includes('User canceled')) return;
      Alert.alert('Error', 'Failed to upload file');
    }
  };

  const currentKnowledge = selectedModelId ? knowledgeStore.getKnowledge(selectedModelId) : [];

  if (downloadedModels.length === 0) {
    return (
      <View style={[styles.container, styles.center, {backgroundColor: theme.colors.surface}]}>
        <Text variant="titleMedium">No models imported.</Text>
        <Text variant="bodySmall" style={{textAlign: 'center', marginTop: 8}}>
          Import a model first to manage its specific knowledge base.
        </Text>
      </View>
    );
  }

  const handleModelPress = (newId: string) => {
    // If the same button is clicked, unselect it
    if (selectedModelId === newId) {
      setSelectedModelId(null);
    } else {
      setSelectedModelId(newId);
    }
  };

  return (
    <View style={[styles.container, {backgroundColor: theme.colors.surface}]}>
      {/* Scrollable Model Buttons (The "imported model buttons") */}
      <View style={styles.tabContainer}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={[
            styles.scrollContent,
            downloadedModels.length <= 1 && {justifyContent: 'center'},
          ]}
          scrollEnabled={downloadedModels.length > 1}
        >
          <View style={styles.tabs}>
            {downloadedModels.map(m => {
              const isSelected = selectedModelId === m.id;
              return (
                <Button
                  key={m.id}
                  mode="outlined"
                  onPress={() => handleModelPress(m.id)}
                  style={[
                    styles.tabButton,
                    isSelected && {backgroundColor: theme.colors.secondaryContainer},
                  ]}
                  labelStyle={[
                    styles.tabButtonLabel,
                    isSelected && {color: theme.colors.onSecondaryContainer},
                  ]}
                >
                  {m.name}
                </Button>
              );
            })}
          </View>
        </ScrollView>
      </View>

      {/* Requirement: Only show the options/header AFTER a model button is clicked/selected */}
      {selectedModelId ? (
        <>
          {/* Selected Model Info & Plus Action */}
          <View style={styles.header}>
            <View style={styles.modelInfo}>
              <Text variant="headlineSmall" style={styles.modelName}>
                {selectedModel?.name}
              </Text>
              <View style={styles.statusBadge}>
                <View style={[
                  styles.statusDot,
                  {backgroundColor: isSelectedModelActive ? '#4CAF50' : '#9E9E9E'}
                ]} />
                <Text variant="bodySmall" style={styles.modelLabel}>
                  {isSelectedModelActive ? 'Active Now' : 'Imported (Not Loaded)'}
                </Text>
              </View>
            </View>

            <Menu
              visible={plusMenuVisible}
              onDismiss={() => setPlusMenuVisible(false)}
              anchor={
                <IconButton
                  icon={() => <PlusIcon stroke={theme.colors.primary} width={28} height={28} />}
                  onPress={() => setPlusMenuVisible(true)}
                  style={styles.plusButton}
                />
              }
            >
              <Menu.Item onPress={handleUploadFile} title="Upload Document" leadingIcon="upload" />
              <Menu.Item onPress={handleWriteKnowledge} title="Write Knowledge" leadingIcon="pencil-plus" />
            </Menu>
          </View>

          <FlatList
            data={currentKnowledge}
            keyExtractor={item => item.id}
            contentContainerStyle={styles.list}
            renderItem={({item}) => (
              <List.Accordion
                title={item.title}
                description={item.type === 'file' ? `File: ${item.fileName}` : 'Manual Entry'}
                left={props => <List.Icon {...props} icon={item.type === 'file' ? 'file-document' : 'text-subject'} />}
                expanded={expandedItems[item.id]}
                onPress={() => toggleExpand(item.id)}
                style={styles.accordion}
              >
                <View style={styles.expandedContent}>
                  <Text variant="bodyMedium" style={styles.contentText}>{item.content}</Text>
                  <View style={styles.itemActions}>
                    <Button
                      mode="text"
                      icon={() => <PencilLineIcon stroke={theme.colors.primary} width={18} height={18} />}
                      onPress={() => handleEditKnowledge(item)}
                    >
                      Edit
                    </Button>
                    <Button
                      mode="text"
                      textColor={theme.colors.error}
                      icon={() => <TrashIcon stroke={theme.colors.error} width={18} height={18} />}
                      onPress={() => handleDelete(item)}
                    >
                      Delete
                    </Button>
                  </View>
                </View>
              </List.Accordion>
            )}
            ListEmptyComponent={
              <View style={styles.empty}>
                <Text variant="bodyMedium">No knowledge added for this model.</Text>
              </View>
            }
          />
        </>
      ) : (
        <View style={styles.empty}>
          <Text variant="bodyMedium">Select a model above to manage its knowledge.</Text>
        </View>
      )}

      <Portal>
        <Dialog visible={dialogVisible} onDismiss={() => setDialogVisible(false)}>
          <Dialog.Title>{editingItem ? 'Edit Knowledge' : 'Add Knowledge'}</Dialog.Title>
          <Dialog.Content>
            <TextInput
              label="Title"
              value={title}
              onChangeText={setTitle}
              mode="outlined"
              style={styles.input}
            />
            <TextInput
              label="Knowledge Content"
              value={content}
              onChangeText={setContent}
              mode="outlined"
              multiline
              numberOfLines={10}
              style={styles.inputContent}
            />
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setDialogVisible(false)}>Cancel</Button>
            <Button onPress={handleSave} disabled={!title.trim() || !content.trim()}>Save</Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  center: {
    justifyContent: 'center',
    alignItems: 'center',
    padding: 40,
  },
  tabContainer: {
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#ccc',
  },
  scrollContent: {
    paddingHorizontal: 16,
    flexGrow: 1,
  },
  tabs: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'center',
  },
  tabButton: {
    borderRadius: 0,
    width: Dimensions.get('window').width - 32,
    height: 52,
    justifyContent: 'center',
    borderWidth: 1.5,
  },
  tabButtonLabel: {
    fontSize: 14,
    marginHorizontal: 16,
    fontWeight: 'bold',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 20,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#eee',
    backgroundColor: 'rgba(0,0,0,0.01)',
  },
  modelInfo: {
    flex: 1,
  },
  modelName: {
    fontWeight: 'bold',
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 6,
  },
  modelLabel: {
    opacity: 0.6,
  },
  plusButton: {
    margin: 0,
  },
  list: {
    paddingBottom: 20,
  },
  accordion: {
    backgroundColor: 'transparent',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#eee',
  },
  expandedContent: {
    padding: 16,
    backgroundColor: 'rgba(0,0,0,0.02)',
  },
  contentText: {
    marginBottom: 16,
    opacity: 0.8,
  },
  itemActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
  },
  empty: {
    padding: 60,
    alignItems: 'center',
  },
  input: {
    marginBottom: 10,
  },
  inputContent: {
    marginBottom: 10,
    minHeight: 200,
  },
});
