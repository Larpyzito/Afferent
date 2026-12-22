import React from 'react';
import {observer} from 'mobx-react';

interface ChatEmptyPlaceholderProps {
  onSelectModel: () => void;
  bottomComponentHeight: number;
}

interface ChatEmptyPlaceholderProps {
  onSelectModel: () => void;
  bottomComponentHeight: number;
}

export const ChatEmptyPlaceholder = observer(
  ({}: ChatEmptyPlaceholderProps) => {
    return null;
  },
);
