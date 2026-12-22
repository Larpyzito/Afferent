import {makeAutoObservable, runInAction} from 'mobx';
import {makePersistable} from 'mobx-persist-store';
import AsyncStorage from '@react-native-async-storage/async-storage';

/** 'full': the app adds its identity and behaviour rules. 'clean': only your own prompt. */
export type HiddenPromptMode = 'full' | 'clean';

export class UserStore {
  hiddenPromptMode: HiddenPromptMode = 'full';
  palHiddenPromptModes: Record<string, HiddenPromptMode> = {};
  userName: string = '';
  userAvatar: string | undefined = undefined;
  userDescription: string = '';
  primaryPrompt: string = '';
  buddyName: string = '';
  showMessageTimestamp: boolean = true;
  showThinkingOption: boolean = false;

  constructor() {
    makeAutoObservable(this);
    makePersistable(this, {
      name: 'UserStore',
      properties: [
        'userName',
        'userAvatar',
        'userDescription',
        'primaryPrompt',
        'hiddenPromptMode',
        'palHiddenPromptModes',
        'buddyName',
        'showMessageTimestamp',
        'showThinkingOption',
      ],
      storage: AsyncStorage,
    });
  }

  setHiddenPromptMode(mode: HiddenPromptMode) {
    runInAction(() => {
      this.hiddenPromptMode = mode;
    });
  }

  /** Pass undefined to make the pal follow the app-wide setting again. */
  setPalHiddenPromptMode(palId: string, mode?: HiddenPromptMode) {
    runInAction(() => {
      if (mode) {
        this.palHiddenPromptModes[palId] = mode;
      } else {
        delete this.palHiddenPromptModes[palId];
      }
    });
  }

  resolveHiddenPromptMode(palId?: string): HiddenPromptMode {
    return (
      (palId && this.palHiddenPromptModes[palId]) || this.hiddenPromptMode
    );
  }

  setShowThinkingOption(show: boolean) {
    runInAction(() => {
      this.showThinkingOption = show;
    });
  }

  setShowMessageTimestamp(show: boolean) {
    runInAction(() => {
      this.showMessageTimestamp = show;
    });
  }

  setBuddyName(name: string) {
    runInAction(() => {
      this.buddyName = name;
    });
  }

  setUserName(name: string) {
    runInAction(() => {
      this.userName = name;
    });
  }

  setUserAvatar(avatar: string | undefined) {
    runInAction(() => {
      this.userAvatar = avatar;
    });
  }

  setUserDescription(description: string) {
    runInAction(() => {
      this.userDescription = description;
    });
  }

  setPrimaryPrompt(prompt: string) {
    runInAction(() => {
      this.primaryPrompt = prompt;
    });
  }
}

export const userStore = new UserStore();
