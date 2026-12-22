import {configureFonts, MD3DarkTheme, MD3LightTheme} from 'react-native-paper';

// The phone app's own colours, so both look the same.
import {darkColors, lightColors} from '../../../src/theme/tokens/colors';

export const buildTheme = (dark: boolean) => {
  const base = dark ? MD3DarkTheme : MD3LightTheme;
  return {
    ...base,
    colors: {...base.colors, ...(dark ? darkColors : lightColors)},
    fonts: configureFonts({config: {fontFamily: 'Inter-Regular'}}),
  };
};
export type AppTheme = ReturnType<typeof buildTheme>;
