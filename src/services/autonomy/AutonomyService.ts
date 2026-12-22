import {NativeModules, Platform} from 'react-native';

const {AutonomyModule} = NativeModules;

export const startAutonomyService = (title: string, content: string) => {
  if (Platform.OS === 'android' && AutonomyModule) {
    AutonomyModule.startService(title, content);
  }
};

export const stopAutonomyService = () => {
  if (Platform.OS === 'android' && AutonomyModule) {
    AutonomyModule.stopService();
  }
};

/** Keeps the phone's CPU awake while a reply is being generated, and only then. */
export const setAutonomyWorking = (working: boolean) => {
  if (Platform.OS === 'android' && AutonomyModule?.setWorking) {
    AutonomyModule.setWorking(working);
  }
};

export const triggerSystemNotification = (title: string, message: string) => {
  if (Platform.OS === 'android' && AutonomyModule) {
    AutonomyModule.showNotification(title, message);
  }
};
