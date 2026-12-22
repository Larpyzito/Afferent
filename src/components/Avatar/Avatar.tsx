import * as React from 'react';
import {Image, StyleSheet, View} from 'react-native';

import {MessageType, Theme} from '../../utils/types';
import {getUserAvatarNameColor} from '../../utils';
import {UserCustomIcon} from '../../assets/icons';

// TDOD: Add model name and the user's name?
export const Avatar = React.memo(
  ({
    author,
    currentUserIsAuthor,
    showAvatar,
    showUserAvatars,
    theme,
    style,
  }: {
    author: MessageType.Any['author'];
    currentUserIsAuthor: boolean;
    showAvatar: boolean;
    showUserAvatars?: boolean;
    theme: Theme;
    style?: any;
  }) => {
    const renderAvatar = () => {
      const color = getUserAvatarNameColor(
        author,
        theme.colors.userAvatarNameColors,
      );

      if (author.imageUrl) {
        return (
          <Image
            accessibilityRole="image"
            testID="avatar-image"
            resizeMode="cover"
            source={{uri: author.imageUrl}}
            style={[styles.image]}
          />
        );
      }

      return (
        <View style={[styles.avatarBackground, {backgroundColor: color}]}>
          <UserCustomIcon width={20} height={20} stroke={theme.colors.onSurface} />
        </View>
      );
    };

    return showUserAvatars ? (
      <View
        testID="AvatarContainer"
        style={[
          {
            [currentUserIsAuthor ? 'marginLeft' : 'marginRight']: 4,
          },
          style,
        ]}>
        {showAvatar ? renderAvatar() : <View style={styles.placeholder} />}
      </View>
    ) : null;
  },
);

const styles = StyleSheet.create({
  avatarBackground: {
    alignItems: 'center',
    borderRadius: 16,
    height: 32,
    justifyContent: 'center',
    width: 32,
  },
  image: {
    alignItems: 'center',
    borderRadius: 16,
    height: 32,
    justifyContent: 'center',
    width: 32,
  },
  placeholder: {
    width: 32,
  },
  emoji: {
    fontSize: 18,
  },
});
