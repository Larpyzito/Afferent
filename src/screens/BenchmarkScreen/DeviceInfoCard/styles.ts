import {StyleSheet} from 'react-native';
import {Theme} from '../../../utils/types';

export const createStyles = (theme: Theme) =>
  StyleSheet.create({
    deviceInfoCard: {
      margin: 16,
      borderRadius: 12,
      backgroundColor: theme.colors.surface,
      borderWidth: 1,
      borderColor: theme.colors.outlineVariant,
    },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      padding: 16,
    },
    headerContent: {
      flex: 1,
    },
    headerSummary: {
      color: theme.colors.onSurfaceVariant,
      marginTop: 2,
    },
    section: {
      padding: 16,
      paddingTop: 8,
    },
    sectionTitle: {
      color: theme.colors.primary,
      fontWeight: 'bold',
      marginBottom: 8,
      textTransform: 'uppercase',
    },
    deviceInfoRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      marginBottom: 4,
    },
    deviceInfoLabel: {
      color: theme.colors.onSurfaceVariant,
      flex: 1,
    },
    deviceInfoValue: {
      color: theme.colors.onSurface,
      flex: 2,
      textAlign: 'right',
    },
  });
