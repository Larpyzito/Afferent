import {StyleSheet} from 'react-native';

import {MessageType, Theme} from '../../utils/types';

// Inter-block gap within a single AssistantTurn row.
export const turnBlockStyles = StyleSheet.create({
  blockSpacer: {marginTop: 4},
  nameText: {
    fontSize: 14,
    fontWeight: '700',
    marginBottom: 2,
    opacity: 0.9,
  },
});

const styles = ({
  currentUserIsAuthor,
  message,
  messageWidth,
  roundBorder,
  theme,
}: {
  currentUserIsAuthor: boolean;
  message: MessageType.DerivedAny;
  messageWidth: number;
  roundBorder: boolean;
  theme: Theme;
}) =>
  StyleSheet.create({
    container: {
      alignItems: 'flex-start',
      alignSelf: currentUserIsAuthor ? 'flex-end' : 'flex-start',
      flexDirection: currentUserIsAuthor ? 'row-reverse' : 'row',
      marginBottom: message.type === 'dateHeader' ? 0 : 4 + message.offset,
      // marginHorizontal removed to allow side-brushing
    },
    contentContainer: {
      backgroundColor:
        !currentUserIsAuthor || message.type === 'image'
          ? theme.colors.secondary
          : theme.colors.authorBubbleBackground,
      borderBottomLeftRadius:
        currentUserIsAuthor || roundBorder
          ? theme.borders.messageBorderRadius
          : 0,
      borderBottomRightRadius: currentUserIsAuthor
        ? roundBorder
          ? theme.borders.messageBorderRadius
          : 0
        : theme.borders.messageBorderRadius,
      borderColor: 'transparent',
      borderRadius: theme.borders.messageBorderRadius,
      overflow: 'hidden',
      paddingHorizontal: 12,
      paddingVertical: 8,
    },
    dateHeader: {
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 32,
      marginTop: 16,
    },
    pressable: {
      maxWidth: messageWidth,
    },
  });

export default styles;
