// React Native Web's Alert does nothing; this one shows a dialog in the app's style.
import React from 'react';
import {makeAutoObservable} from 'mobx';
import {observer} from 'mobx-react';
import {Button, Dialog, Portal, Text} from 'react-native-paper';

interface AlertButton {
  text?: string;
  onPress?: () => void;
  style?: 'default' | 'cancel' | 'destructive';
}
interface Shown {
  title: string;
  message?: string;
  buttons: AlertButton[];
}

class AlertQueue {
  queue: Shown[] = [];
  constructor() {
    makeAutoObservable(this);
  }
  push(s: Shown) {
    this.queue.push(s);
  }
  pop() {
    this.queue.shift();
  }
}
const alerts = new AlertQueue();

export const Alert = {
  alert(title: string, message?: string, buttons?: AlertButton[]) {
    alerts.push({title, message, buttons: buttons?.length ? buttons : [{text: 'OK'}]});
  },
};

export const AlertHost: React.FC = observer(() => {
  const a = alerts.queue[0];
  return (
    <Portal>
      <Dialog visible={!!a} onDismiss={() => alerts.pop()} style={{maxWidth: 520, alignSelf: 'center', width: '90%' as unknown as number}}>
        {a && (
          <>
            <Dialog.Title>{a.title}</Dialog.Title>
            {!!a.message && (
              <Dialog.Content>
                <Text variant="bodyMedium">{a.message}</Text>
              </Dialog.Content>
            )}
            <Dialog.Actions>
              {a.buttons.map((b, i) => (
                <Button
                  key={i}
                  textColor={b.style === 'destructive' ? '#d32f2f' : undefined}
                  onPress={() => {
                    alerts.pop();
                    b.onPress?.();
                  }}>
                  {b.text ?? 'OK'}
                </Button>
              ))}
            </Dialog.Actions>
          </>
        )}
      </Dialog>
    </Portal>
  );
});
