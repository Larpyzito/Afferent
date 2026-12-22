// What the phone's screens import from '../../utils', on the desktop.
import * as React from 'react';

import {l10n} from '../../../../src/locales';

export const L10nContext = React.createContext<(typeof l10n)[keyof typeof l10n]>(l10n.en);
