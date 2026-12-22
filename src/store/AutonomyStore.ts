import {makeAutoObservable, reaction, runInAction} from 'mobx';
import {makePersistable} from 'mobx-persist-store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {startAutonomyService, stopAutonomyService} from '../services/autonomy/AutonomyService';

export class AutonomyStore {
  enabled: boolean = false;
  idleTimerEnabled: boolean = false;
  idleIntervalRange: [number, number] = [5, 60];
  multiMessageEnabled: boolean = false; // Hidden from UI but internal
  progressiveWorryEnabled: boolean = false;
  worryModeEnabled: boolean = false;
  notificationsEnabled: boolean = false;
  proactivePrompt: string = "The user hasn't replied in a long time. Send a short, worried message to check on them.";

  constructor() {
    makeAutoObservable(this);
    makePersistable(this, {
      name: 'AutonomyStore',
      properties: [
        'enabled',
        'idleTimerEnabled',
        'idleIntervalRange',
        'multiMessageEnabled',
        'progressiveWorryEnabled',
        'worryModeEnabled',
        'notificationsEnabled',
        'proactivePrompt',
      ],
      storage: AsyncStorage,
    }).then(() => {
      runInAction(() => {
        this.setupServiceReaction();
      });
    });
  }

  private setupServiceReaction() {
    // Automatically start/stop the foreground service based on the 'enabled' state
    reaction(
      () => this.enabled,
      (enabled) => {
        if (enabled) {
          startAutonomyService('Afferent', 'Autonomy active');
          this.multiMessageEnabled = true;
        } else {
          stopAutonomyService();
          this.multiMessageEnabled = false;
          this.idleTimerEnabled = false;
          this.progressiveWorryEnabled = false;
          this.worryModeEnabled = false;
        }
      },
      { fireImmediately: true }
    );
  }

  setProactivePrompt = (prompt: string) => {
    runInAction(() => {
      this.proactivePrompt = prompt;
    });
  };

  setNotificationsEnabled = (value: boolean) => {
    runInAction(() => {
      this.notificationsEnabled = value;
    });
  };

  setEnabled = (value: boolean) => {
    runInAction(() => {
      this.enabled = value;
      this.multiMessageEnabled = value;
    });
  };

  setIdleTimerEnabled = (value: boolean) => {
    runInAction(() => {
      this.idleTimerEnabled = value;
      if (!value) {
        this.progressiveWorryEnabled = false;
      }
    });
  };

  setWorryModeEnabled = (value: boolean) => {
    runInAction(() => {
      this.worryModeEnabled = value;
    });
  };

  setIdleIntervalRange = (range: [number, number]) => {
    runInAction(() => {
      this.idleIntervalRange = range;
    });
  };

  setMultiMessageEnabled = (value: boolean) => {
    runInAction(() => {
      this.multiMessageEnabled = value;
    });
  };

  setProgressiveWorryEnabled = (value: boolean) => {
    runInAction(() => {
      this.progressiveWorryEnabled = value;
    });
  };
}

export const autonomyStore = new AutonomyStore();
