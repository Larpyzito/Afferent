// Builds the window's code into dist/. Screens shared with the phone app are imported
// from its source (../../src); React Native resolves to React Native Web.
import * as esbuild from 'esbuild';
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const nm = p => path.join(here, 'node_modules', p);
const out = path.join(here, 'dist');
fs.mkdirSync(path.join(out, 'fonts'), {recursive: true});

// One copy of each library, whichever folder the importing file sits in.
const shim = n => path.join(here, 'renderer', 'shims', n);
const alias = {
  'react-native': shim('rn.ts'),
  '@dr.pogodin/react-native-fs': shim('fs.ts'),
  '@react-native-async-storage/async-storage': shim('asyncStorage.ts'),
  '@react-navigation/native': shim('navigation.ts'),
  '@react-native-documents/picker': shim('picker.ts'),
  lodash: nm('lodash'),
  dayjs: nm('dayjs'),
  '@react-native-community/slider': nm('@react-native-community/slider'),
  'mobx-persist-store': nm('mobx-persist-store'),
  react: nm('react'),
  'react-dom': nm('react-dom'),
  'react-native-paper': nm('react-native-paper'),
  'react-native-safe-area-context': nm('react-native-safe-area-context'),
  'react-native-vector-icons': nm('react-native-vector-icons'),
  mobx: nm('mobx'),
  'mobx-react': nm('mobx-react'),
};

// The phone's app-wide modules (all its stores, every component...) are swapped for the
// desktop's small stand-ins when a shared phone file imports them.
const PHONE = path.join(here, '..', '..', 'src');
const SWAP = {
  store: 'store.ts',
  hooks: 'hooks.ts',
  utils: 'utils.ts',
  components: 'components.ts',
  [path.join('utils', 'exportUtils')]: 'exportUtils.ts',
  [path.join('utils', 'keepAwake')]: 'keepAwake.ts',
  [path.join('services', 'experiments', 'sandbox')]: 'sandbox.ts',
};
const swapPhoneModules = {
  name: 'swap-phone-modules',
  setup(b) {
    b.onResolve({filter: /^\.\.?\//}, args => {
      if (!args.importer.startsWith(PHONE)) {
        return undefined;
      }
      const rel = path.relative(PHONE, path.resolve(path.dirname(args.importer), args.path));
      return SWAP[rel] ? {path: shim(SWAP[rel])} : undefined;
    });
  },
};

await esbuild.build({
  plugins: [swapPhoneModules],
  entryPoints: [path.join(here, 'renderer', 'index.tsx')],
  bundle: true,
  outfile: path.join(out, 'app.js'),
  platform: 'browser',
  format: 'iife',
  target: 'chrome130',
  alias,
  resolveExtensions: ['.web.tsx', '.web.ts', '.web.js', '.tsx', '.ts', '.jsx', '.js', '.json'],
  mainFields: ['browser', 'module', 'main'],
  loader: {'.js': 'jsx', '.ttf': 'file', '.png': 'file'},
  jsx: 'automatic',
  define: {
    'process.env.NODE_ENV': '"production"',
    __DEV__: 'false',
    global: 'window',
  },
  minify: true,
  sourcemap: true,
  logLevel: 'warning',
});

// Fonts: the phone app's Inter, and the icon font Paper uses.
const fonts = [
  [path.join(here, '..', '..', 'android', 'app', 'src', 'main', 'assets', 'fonts'), ['Inter-Regular.ttf', 'Inter-Medium.ttf', 'Inter-SemiBold.ttf', 'Inter-Bold.ttf', 'Inter-Light.ttf']],
  [nm('react-native-vector-icons/Fonts'), ['MaterialCommunityIcons.ttf']],
];
for (const [dir, names] of fonts) {
  for (const n of names) {
    fs.copyFileSync(path.join(dir, n), path.join(out, 'fonts', n));
  }
}
fs.copyFileSync(path.join(here, 'renderer', 'index.html'), path.join(out, 'index.html'));
console.log('built dist/');
