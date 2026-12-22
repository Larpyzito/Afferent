// The phone's document picker, as a desktop open dialog.
import {afferent} from '../api';

export const types = {allFiles: '*', json: 'json', plainText: 'txt'};
export async function pick(_o?: {type?: unknown}) {
  const f = await afferent.dialog.pickFile('Choose a file', ['gguf', 'json', 'txt']);
  if (!f) {
    throw new Error('cancelled');
  }
  return [{uri: f.path, name: f.name, size: f.size}];
}
