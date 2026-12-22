import React, {useContext} from 'react';
import {View} from 'react-native';

import {Text} from 'react-native-paper';

import {useTheme} from '../../hooks';

import {styles} from './styles';

import {L10nContext} from '../../utils';
import {MessageType} from '../../utils/types';

const hapticOptions = {
  enableVibrateFallback: true,
  ignoreAndroidSystemSettings: false,
};

interface AssistantTurnFooterProps {
  message: MessageType.Any;
}

/**
 * Turn-level chrome (timing + copy + interrupt status) rendered once per
 * assistant row, below all step blocks. Each slot is gated only by field
 * presence:
 *
 *   - `metadata.timings` present       → render the timing line
 *   - `metadata.copyable` true         → render the copy button
 *   - `metadata.interrupted` true      → render the interrupted status
 *   - `metadata.truncationLikely` true → upgrade status to "cut off"
 *
 * On a turn aborted mid-stream with partial content, `copyable` is true
 * but `timings` is absent — the footer renders the copy button alone.
 * Used by both AssistantTurn rows and legacy assistant Text rows.
 */
export const AssistantTurnFooter: React.FC<AssistantTurnFooterProps> = ({
  message,
}) => {
  const theme = useTheme();
  const l10n = useContext(L10nContext);
  const {copyable, timings, interrupted, truncationLikely} =
    message.metadata || {};

  if (!interrupted) {
    return null;
  }

  const componentStyles = styles({theme});

  return (
    <View style={componentStyles.container} testID="assistant-turn-footer">
      {interrupted ? (
        <Text
          style={componentStyles.interruptedStatus}
          testID="footer-interrupted-status">
          {truncationLikely
            ? l10n.components.bubble.truncated
            : l10n.components.bubble.interrupted}
        </Text>
      ) : null}
    </View>
  );
};
