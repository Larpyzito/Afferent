// The phone's file library, on Afferent's folder on this PC (%APPDATA%\Afferent).
import {afferent} from '../api';

export const DocumentDirectoryPath: string = afferent.files.dataDirSync();

export const exists = (p: string) => afferent.files.exists(p);
export const mkdir = (p: string) => afferent.files.mkdir(p);
export const readFile = (p: string, _enc?: string) => afferent.files.read(p);
export const writeFile = (p: string, text: string, _enc?: string) => afferent.files.write(p, text);
export const appendFile = (p: string, text: string, _enc?: string) => afferent.files.append(p, text);
export const unlink = (p: string) => afferent.files.remove(p);
export const copyFile = (from: string, to: string) => afferent.files.copyIn(from, to);
export const readDir = async (p: string) =>
  (await afferent.files.list(p)).map(e => ({
    name: e.name,
    path: `${p.replace(/[\\/]$/, '')}/${e.name}`,
    isFile: () => e.file,
    isDirectory: () => !e.file,
  }));
export const stat = async (p: string) => ({size: await afferent.files.size(p)});

export default {DocumentDirectoryPath, exists, mkdir, readFile, writeFile, appendFile, unlink, copyFile, readDir, stat};
