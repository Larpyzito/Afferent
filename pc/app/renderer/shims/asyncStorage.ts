// The phone's key-value storage, as small files in Afferent's folder.
import {afferent} from '../api';

const file = (key: string) => `store/${key.replace(/[^a-zA-Z0-9._-]/g, '_')}.json`;

const AsyncStorage = {
  async getItem(key: string) {
    return (await afferent.files.exists(file(key))) ? afferent.files.read(file(key)) : null;
  },
  async setItem(key: string, value: string) {
    await afferent.files.write(file(key), value);
  },
  async removeItem(key: string) {
    await afferent.files.remove(file(key));
  },
};
export default AsyncStorage;
