import React from 'react';
import {StyleSheet, View} from 'react-native';
import {observer} from 'mobx-react';
import {Icon, PaperProvider, Text, TouchableRipple, useTheme} from 'react-native-paper';

import {buildTheme as buildPhoneTheme} from '../../../src/utils/theme';
import {l10n} from '../../../src/locales';
import {DialsPage} from './DialsPage';
import {EditorPage, LabPage} from './LabPages';
import {AlertHost} from './shims/alert';
import {L10nContext} from './shims/utils';
import {nav, uiStore} from './stores';

import {ModelsScreen} from './ModelsScreen';

type Page = 'models' | 'dials' | 'lab' | 'editor';

const PAGES: Array<{page: Exclude<Page, 'editor'>; label: string; icon: string; ready: boolean}> = [
  {page: 'models', label: 'Models', icon: 'cube-outline', ready: true},
  {page: 'dials', label: 'Dials', icon: 'tune-variant', ready: true},
  {page: 'lab', label: 'Lab', icon: 'flask-outline', ready: true},
];

const Rail: React.FC<{page: Page; onPage: (p: Page) => void}> = ({page, onPage}) => {
  const theme = useTheme();
  return (
    <View style={[styles.rail, {backgroundColor: (theme.colors as any).surfaceContainer ?? theme.colors.surfaceVariant}]}>
      <Text variant="titleMedium" style={[styles.brand, {color: theme.colors.primary}]}>
        Afferent
      </Text>
      {PAGES.map(p => {
        const on = p.page === page || (p.page === 'lab' && page === 'editor');
        return (
          <TouchableRipple
            key={p.page}
            disabled={!p.ready}
            onPress={() => onPage(p.page)}
            style={styles.railItem}
            accessibilityLabel={p.label}>
            <View style={styles.railInner}>
              <View style={[styles.railPill, on && {backgroundColor: theme.colors.secondaryContainer}]}>
                <Icon source={p.icon} size={22} color={p.ready ? theme.colors.onSurface : theme.colors.outline} />
              </View>
              <Text variant="labelMedium" style={{color: p.ready ? theme.colors.onSurface : theme.colors.outline}}>
                {p.label}
              </Text>
              {!p.ready && (
                <Text variant="labelSmall" style={{color: theme.colors.outline}}>
                  soon
                </Text>
              )}
            </View>
          </TouchableRipple>
        );
      })}
    </View>
  );
};

export const App: React.FC = observer(() => {
  const theme = buildPhoneTheme({mode: uiStore.colorScheme, language: uiStore.language});
  const page = nav.page;
  return (
    <PaperProvider theme={theme}>
      <L10nContext.Provider value={l10n[uiStore.language]}>
        <View style={[styles.root, {backgroundColor: theme.colors.surface}]}>
          <Rail page={page} onPage={p => nav.go(p)} />
          <View style={styles.content}>
            {page === 'models' && <ModelsScreen />}
            {page === 'dials' && <DialsPage />}
            {page === 'lab' && <LabPage />}
            {page === 'editor' && <EditorPage />}
          </View>
        </View>
        <AlertHost />
      </L10nContext.Provider>
    </PaperProvider>
  );
});

const styles = StyleSheet.create({
  root: {flex: 1, flexDirection: 'row', height: '100%' as unknown as number},
  rail: {width: 92, alignItems: 'center', paddingTop: 16},
  brand: {marginBottom: 20},
  railItem: {width: 80, borderRadius: 16, marginBottom: 8},
  railInner: {alignItems: 'center', paddingVertical: 6},
  railPill: {width: 56, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', marginBottom: 4},
  content: {flex: 1},
});
