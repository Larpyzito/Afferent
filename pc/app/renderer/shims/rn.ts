// React Native for the desktop: React Native Web, with a working Alert and a back button.
export * from 'react-native-web';
export {Alert} from './alert';

type Listener = () => boolean | null | undefined;
const listeners: Listener[] = [];

/** Android's back button, pressed by the desktop's own back arrow (and Escape). */
export const BackHandler = {
  addEventListener(_name: string, fn: Listener) {
    listeners.push(fn);
    return {
      remove: () => {
        const i = listeners.lastIndexOf(fn);
        if (i >= 0) {
          listeners.splice(i, 1);
        }
      },
    };
  },
  exitApp() {},
};

/** Runs the newest back listener first, as Android does. Returns true if one handled it. */
export function pressBack(): boolean {
  for (let i = listeners.length - 1; i >= 0; i--) {
    if (listeners[i]()) {
      return true;
    }
  }
  return false;
}
