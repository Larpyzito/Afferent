import React from 'react';
import {StyleSheet, View} from 'react-native';
import {Icon, Text} from 'react-native-paper';

import {useTheme} from '../../hooks';

/** A small label with an icon, e.g. "Built-in" or "Contains code". */
export const Tag: React.FC<{icon: string; label: string; warn?: boolean}> = ({
  icon,
  label,
  warn,
}) => {
  const theme = useTheme();
  const color = warn
    ? theme.colors.onTertiaryContainer
    : theme.colors.onSurfaceVariant;
  return (
    <View
      style={[
        styles.tag,
        {
          backgroundColor: warn
            ? theme.colors.tertiaryContainer
            : theme.colors.surfaceContainerHigh,
        },
      ]}>
      <Icon source={icon} size={13} color={color} />
      <Text variant="labelSmall" style={[styles.text, {color}]}>
        {label}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 8,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  text: {marginLeft: 4},
});
