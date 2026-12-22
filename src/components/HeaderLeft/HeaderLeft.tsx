import React from 'react';
import {TouchableOpacity, View, StyleSheet} from 'react-native';
import {DrawerNavigationProp} from '@react-navigation/drawer';
import {useNavigation} from '@react-navigation/native';
import {observer} from 'mobx-react';
import {Badge} from 'react-native-paper';

import {styles as baseStyles} from './styles';
import {MenuIcon} from '../../assets/icons';
import {useTheme} from '../../hooks';
import {chatSessionStore} from '../../store';

export const HeaderLeft: React.FC = observer(() => {
  const theme = useTheme();
  const navigation = useNavigation<DrawerNavigationProp<any>>();

  const unreadCount = chatSessionStore.totalUnreadCount;
  const unreadDisplay = chatSessionStore.totalUnreadCountDisplay;

  return (
    <TouchableOpacity
      style={[baseStyles.menuIcon]}
      testID="menu-button"
      accessibilityLabel="Open drawer"
      onPress={() => navigation.openDrawer()}>
      <View>
        <MenuIcon stroke={theme.colors.primary} />
        {unreadCount > 0 && (
          <Badge
            visible={true}
            size={16}
            style={[
              styles.badge,
              {backgroundColor: theme.colors.error},
            ]}>
            {unreadDisplay}
          </Badge>
        )}
      </View>
    </TouchableOpacity>
  );
});

const styles = StyleSheet.create({
  badge: {
    position: 'absolute',
    top: -4,
    left: -4,
  },
});
