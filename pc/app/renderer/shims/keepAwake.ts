import {afferent} from '../api';

export const activateKeepAwake = () => void afferent.power.keepAwake(true);
export const deactivateKeepAwake = () => void afferent.power.keepAwake(false);
