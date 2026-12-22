// The phone's navigation, mapped onto the desktop's pages.
import {useEffect} from 'react';

import {nav} from '../stores';

const PAGES: Record<string, 'models' | 'dials' | 'lab' | 'editor'> = {
  Dials: 'dials',
  Lab: 'lab',
  Models: 'models',
  Experiment: 'editor',
};

export const useNavigation = () => ({
  navigate: (route: string, params?: Record<string, unknown>) => {
    const p = PAGES[route];
    if (p) {
      nav.go(p, params);
    }
  },
  setOptions: () => {},
  goBack: () => nav.go('lab'),
});
export const useRoute = () => ({params: nav.params});
/** The desktop's pages are mounted only while shown, so focus is the lifetime. */
export const useFocusEffect = (fn: () => void | (() => void)) => {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(fn, [fn]);
};
export const NavigationContext = require('react').createContext(undefined);
