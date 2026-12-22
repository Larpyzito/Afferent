import {autonomyStore, palStore, userStore} from '../store';
import {triggerSystemNotification} from '../services/autonomy/AutonomyService';

/**
 * Sends a real system notification via the native bridge.
 */
export const showNotification = (message: string, palId?: string) => {
  // Always send notifications for generated messages, regardless of Autonomy features
  if (!message.trim()) {
    return;
  }

  const activePal = palId ? palStore.pals.find(p => p.id === palId) : null;
  // Use the Buddy name from store if it's a generic model, otherwise use the Pal's name
  const title = activePal ? activePal.name : userStore.buddyName;

  triggerSystemNotification(title, message);
};
