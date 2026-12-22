import React, {useContext, useEffect, useRef} from 'react';
import {Animated, Pressable, View} from 'react-native';
import {observer} from 'mobx-react';

import {useTheme} from '../../hooks';
import {ttsStore} from '../../store';
import {L10nContext} from '../../utils';
import {
  ChevronDownIcon,
  StopIcon,
  VolumeOnIcon,
  VolumeMinIcon,
} from '../../assets/icons';

import {createStyles} from './styles';

const EXPAND_DURATION_MS = 220;
// Collapsed width = speaker half only; expanded adds divider (1) + chevron (26).
const RIGHT_SIDE_WIDTH = 27;

const pickSpeakerIcon = (autoSpeakEnabled: boolean, isPlaying: boolean) => {
  if (isPlaying) {
    return StopIcon;
  }
  return autoSpeakEnabled ? VolumeOnIcon : VolumeMinIcon;
};

/**
 * Compact voice control. Collapses to a dimmed speaker icon when auto-speak
 * is OFF (quietly present, doesn't compete with send). Expands to a full
 * split-pill — speaker + divider + chevron — when active, playing, or when
 * setup is still needed. Hidden entirely when TTS is unavailable.
 */
export const VoiceChip: React.FC = observer(() => {
  return null;
});
