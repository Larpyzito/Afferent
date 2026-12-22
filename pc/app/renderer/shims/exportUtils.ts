// The phone's share sheet, as a desktop save dialog.
import {afferent} from '../api';

export const shareTextFile = async (text: string, fileName: string, _mime?: string) => {
  await afferent.dialog.saveText(fileName, text);
};
