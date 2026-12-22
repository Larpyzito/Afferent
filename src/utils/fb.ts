// Firebase App Check served only the online benchmark upload. Afferent is offline and
// leaves Firebase out of the build (see react-native.config.js), so these report that.
const OFFLINE = 'Sharing benchmarks online is not part of this offline build';

export const initializeAppCheck = async (): Promise<void> => {
  throw new Error(OFFLINE);
};

export const getAppCheckToken = async (): Promise<string> => {
  throw new Error(OFFLINE);
};
