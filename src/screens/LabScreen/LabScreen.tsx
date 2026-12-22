import React, {useContext, useEffect, useState} from 'react';
import {Alert, Platform, ScrollView, StyleSheet, View} from 'react-native';
import {observer} from 'mobx-react';
import {Button, Card, Icon, Text, TouchableRipple} from 'react-native-paper';
import {pick, types} from '@react-native-documents/picker';
import * as RNFS from '@dr.pogodin/react-native-fs';

import {useTheme} from '../../hooks';
import {t} from '../../locales';
import {L10nContext} from '../../utils';
import {experimentStore} from '../../store';
import {hasCode} from '../../services/experiments/check';
import type {Experiment} from '../../services/experiments/types';

import {RunPanel} from './RunPanel';
import {experimentText, FAMILY} from './labels';
import {Tag} from './Tag';

const SECTIONS: Array<NonNullable<Experiment['family']>> = [
  'study',
  'chamber',
  'mine',
];

/**
 * The name without its family prefix, which the section heading already says.
 * Built-in names are translated, so their prefix may be in another language.
 */
export const shortName = (name: string, builtIn?: boolean) => {
  const s = name.replace(builtIn ? /^[^:]{1,24}: / : /^(Study|Chamber): /, '');
  return s.charAt(0).toUpperCase() + s.slice(1);
};

const ExperimentRow: React.FC<{exp: Experiment; onOpen: () => void}> = ({
  exp,
  onOpen,
}) => {
  const theme = useTheme();
  const l10n = useContext(L10nContext);
  const lab = l10n.afferent.lab;
  const text = experimentText(l10n.afferent, exp);
  const family = FAMILY[exp.family ?? 'mine'];
  return (
    <Card mode="outlined" style={styles.row}>
      <TouchableRipple
        onPress={onOpen}
        borderless
        style={styles.ripple}
        testID={`experiment-${exp.id}`}
        accessibilityRole="button">
        <View style={styles.rowInner}>
          <View
            style={[
              styles.badge,
              {backgroundColor: theme.colors[family.container]},
            ]}>
            <Icon
              source={family.icon}
              size={22}
              color={theme.colors[family.onContainer]}
            />
          </View>
          <View style={styles.grow}>
            <Text variant="titleSmall">
              {shortName(text.name, exp.builtIn)}
            </Text>
            {!!text.description && (
              <Text
                variant="bodySmall"
                numberOfLines={2}
                style={{color: theme.colors.onSurfaceVariant}}>
                {text.description}
              </Text>
            )}
            <View style={styles.tags}>
              {exp.builtIn && <Tag icon="lock-outline" label={lab.builtIn} />}
              {hasCode(exp) && (
                <Tag icon="code-braces" label={lab.containsCode} warn />
              )}
            </View>
          </View>
          <Icon
            source="chevron-right"
            size={22}
            color={theme.colors.onSurfaceVariant}
          />
        </View>
      </TouchableRipple>
    </Card>
  );
};

export const LabScreen: React.FC = observer(() => {
  const theme = useTheme();
  const l10n = useContext(L10nContext);
  const lab = l10n.afferent.lab;
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    experimentStore.load().catch(() => undefined);
  }, []);

  const exp = open ? experimentStore.find(open) : undefined;
  if (exp) {
    return (
      <RunPanel
        experiment={exp}
        onBack={() => setOpen(null)}
        onOpen={setOpen}
      />
    );
  }

  const create = async () => {
    const e = await experimentStore.create();
    setOpen(e.id);
  };

  const importFile = async () => {
    try {
      const [file] = await pick({
        type: Platform.OS === 'ios' ? 'public.data' : types.allFiles,
      });
      if (!file) {
        return;
      }
      const text = await RNFS.readFile(file.uri, 'utf8');
      const r = await experimentStore.importText(text);
      if (!r.experiment) {
        Alert.alert(
          lab.fileUnreadable,
          r.problems.map(p => p.message).join('\n'),
        );
        return;
      }
      const errors = r.problems.filter(p => p.level === 'error');
      if (errors.length) {
        Alert.alert(
          lab.importedWithProblems,
          t(
            errors.length > 1 ? lab.importProblemsMany : lab.importProblemsOne,
            {count: errors.length},
          ),
        );
      }
      setOpen(r.experiment.id);
    } catch (error) {
      const message = (error as Error)?.message ?? String(error);
      if (!/cancel/i.test(message)) {
        Alert.alert(lab.importFailed, message);
      }
    }
  };

  return (
    <ScrollView
      style={{backgroundColor: theme.colors.surface}}
      contentContainerStyle={styles.content}
      testID="lab-screen">
      <Text variant="bodyMedium" style={{color: theme.colors.onSurfaceVariant}}>
        {lab.intro}
      </Text>
      <View style={styles.actions}>
        <Button
          mode="contained-tonal"
          icon="plus"
          onPress={create}
          testID="lab-new">
          {lab.newExperiment}
        </Button>
        <Button mode="outlined" icon="file-import-outline" onPress={importFile}>
          {lab.importFile}
        </Button>
      </View>
      {SECTIONS.map(family => {
        const list = experimentStore.all.filter(
          e => (e.family ?? 'mine') === family,
        );
        const title = lab.sections[family];
        const empty = family === 'mine' ? lab.yoursEmpty : undefined;
        return (
          <View key={family}>
            <View style={styles.sectionHead}>
              <Icon
                source={FAMILY[family].icon}
                size={18}
                color={theme.colors.primary}
              />
              <Text variant="titleMedium" style={styles.sectionTitle}>
                {title}
              </Text>
            </View>
            {list.length === 0 && empty && (
              <Text
                variant="bodySmall"
                style={{color: theme.colors.onSurfaceVariant}}>
                {empty}
              </Text>
            )}
            {list.map(e => (
              <ExperimentRow key={e.id} exp={e} onOpen={() => setOpen(e.id)} />
            ))}
          </View>
        );
      })}
    </ScrollView>
  );
});

const styles = StyleSheet.create({
  content: {padding: 16, paddingBottom: 48},
  actions: {flexDirection: 'row', gap: 8, marginTop: 12, flexWrap: 'wrap'},
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 20,
    marginBottom: 6,
  },
  sectionTitle: {marginLeft: 8},
  row: {marginTop: 8, overflow: 'hidden'},
  ripple: {borderRadius: 12},
  rowInner: {flexDirection: 'row', alignItems: 'center', padding: 12, gap: 12},
  badge: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  grow: {flex: 1},
  tags: {flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6},
});
