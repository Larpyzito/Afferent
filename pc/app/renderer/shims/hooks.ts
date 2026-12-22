// The phone's useTheme: the same theme, built the same way, for the desktop's settings.
import {MD3Theme, useTheme as usePaperTheme} from 'react-native-paper';

import {uiStore} from '../stores';
import {buildTheme} from '../../../../src/utils/theme';
import type {Theme} from '../../../../src/utils/types';

const cache = new Map<string, Theme>();
export const useTheme = (): Theme => {
  const paper = usePaperTheme<MD3Theme>();
  const key = `${uiStore.colorScheme}:${uiStore.language}`;
  let t = cache.get(key);
  if (!t) {
    t = {...paper, ...buildTheme({mode: uiStore.colorScheme, language: uiStore.language})} as Theme;
    cache.set(key, t);
  }
  return t;
};
