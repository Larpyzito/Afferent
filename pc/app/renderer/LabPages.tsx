// The Lab and the experiment editor on the desktop: the phone's own screens, with a back
// arrow standing in for Android's back button.
import React, {useEffect} from 'react';
import {StyleSheet, View} from 'react-native';
import {observer} from 'mobx-react';
import {IconButton, Text} from 'react-native-paper';

import {LabScreen} from '../../../src/screens/LabScreen/LabScreen';
import {ExperimentEditorScreen} from '../../../src/screens/ExperimentEditorScreen/ExperimentEditorScreen';
import {useTheme} from './shims/hooks';
import {pressBack} from './shims/rn';
import {nav} from './stores';

/** Escape works like the phone's back button. */
function useEscapeForBack() {
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        pressBack();
      }
    };
    window.addEventListener('keydown', f);
    return () => window.removeEventListener('keydown', f);
  }, []);
}

const Narrow: React.FC<{children: React.ReactNode}> = ({children}) => (
  <View style={styles.narrow}>{children}</View>
);

export const LabPage: React.FC = () => {
  useEscapeForBack();
  return (
    <Narrow>
      <LabScreen />
    </Narrow>
  );
};

export const EditorPage: React.FC = observer(() => {
  const theme = useTheme();
  useEscapeForBack();
  return (
    <Narrow>
      <View style={[styles.bar, {borderBottomColor: theme.colors.outlineVariant}]}>
        <IconButton
          icon="arrow-left"
          accessibilityLabel="Back to the Lab"
          onPress={() => {
            if (!pressBack()) {
              nav.go('lab');
            }
          }}
        />
        <Text variant="titleMedium">Edit experiment</Text>
      </View>
      <ExperimentEditorScreen />
    </Narrow>
  );
});

const styles = StyleSheet.create({
  narrow: {flex: 1, width: '100%' as unknown as number, maxWidth: 900, alignSelf: 'center'},
  bar: {flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1},
});
