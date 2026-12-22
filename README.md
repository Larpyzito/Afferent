<div align="center">

<img src="assets/icon/afferent.png" alt="Afferent" width="128" />

# Afferent

**Steer local language models from the inside, on Android and Windows.**

[![Latest release](https://img.shields.io/github/v/release/Larpyzito/Afferent?style=flat-square&color=7c3aed)](https://github.com/Larpyzito/Afferent/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/Larpyzito/Afferent/total?style=flat-square&color=0ea5e9)](https://github.com/Larpyzito/Afferent/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-22c55e?style=flat-square)](LICENSE)
![Android](https://img.shields.io/badge/Android-3DDC84?style=flat-square&logo=android&logoColor=white)
![Windows](https://img.shields.io/badge/Windows-0078D4?style=flat-square&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCI%2BPHBhdGggZmlsbD0id2hpdGUiIGQ9Ik0yIDMuNWw4LTEuMXY4LjZIMnpNMTEgMi4zTDIyIDF2MTBoLTExek0yIDEyaDh2OC42bC04LTEuMXpNMTEgMTJoMTF2MTBsLTExLTEuM3oiLz48L3N2Zz4%3D)
![Offline](https://img.shields.io/badge/offline-100%25-334155?style=flat-square)

<a href="https://github.com/Larpyzito/Afferent/releases/latest/download/Afferent-1.0.0.apk"><img src="https://img.shields.io/badge/Download-Android%20APK-3DDC84?style=for-the-badge&logo=android&logoColor=white" alt="Download for Android" /></a>
<a href="https://github.com/Larpyzito/Afferent/releases/latest/download/Afferent-Setup-1.0.0.exe"><img src="https://img.shields.io/badge/Download-Windows%20installer-0078D4?style=for-the-badge&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCI%2BPHBhdGggZmlsbD0id2hpdGUiIGQ9Ik0yIDMuNWw4LTEuMXY4LjZIMnpNMTEgMi4zTDIyIDF2MTBoLTExek0yIDEyaDh2OC42bC04LTEuMXpNMTEgMTJoMTF2MTBsLTExLTEuM3oiLz48L3N2Zz4%3D" alt="Download for Windows" /></a>
<a href="https://github.com/Larpyzito/Afferent/releases/latest/download/Afferent-1.0.0-win-x64.zip"><img src="https://img.shields.io/badge/Download-Windows%20portable-475569?style=for-the-badge&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCI%2BPHBhdGggZmlsbD0id2hpdGUiIGQ9Ik0yIDMuNWw4LTEuMXY4LjZIMnpNMTEgMi4zTDIyIDF2MTBoLTExek0yIDEyaDh2OC42bC04LTEuMXpNMTEgMTJoMTF2MTBsLTExLTEuM3oiLz48L3N2Zz4%3D" alt="Download Windows portable zip" /></a>

Made by [Larpyzito](https://github.com/Larpyzito)

</div>

Run `.gguf` language models on your Android phone or Windows PC and steer what happens inside
them as they write. Recreates published activation-steering research, with a lab for running and
building experiments. No internet required.

## Features

**Dials**
- Study dials from *The Pain Axis*, built with the paper's method
- Chamber dials from the AI Torture Chamber (pain, fear, sadness, pleasure, random control)
- 24 feeling and behaviour dials, plus your own from example sentences
- Add, hold or remove; new text only or the whole conversation
- Presets, live readings, research log, LoRA adapters with strength control

**Lab**
- The study's 3 experiments and the chamber's 4, run step for step
- Experiment editor: copy any of them or build your own
- Preview the exact prompts before running
- Code steps in a sandbox
- Results with 95% intervals and fixed hypotheses; CSV and JSON export

Both versions share the same dials, experiment files and engine, and give the same results on the
same model. [Experiment file format](docs/experiments-guide.md)

## Download

From [Releases](../../releases):

| | File |
|---|---|
| Android | `Afferent-1.0.0.apk` |
| Windows installer | `Afferent-Setup-1.0.0.exe` |
| Windows portable | `Afferent-1.0.0-win-x64.zip` |

**Android:** add a `.gguf` model from your phone's storage, load it, and build its dials on the
Dials screen. 1B to 4B works best; 4B is already slow. 7B and larger can crash the app and may
not work at all (5B and 6B are untested). For large models, turn on **Settings → Save memory**:
slower, but Android won't close the app. In the end it all depends on the amount of memory the device has.

**Windows:** Windows 10 or 11, 64-bit. A Vulkan graphics card (NVIDIA, AMD or Intel) runs models
much faster; without one, the CPU is used. 6 GB of graphics memory fits an 8B model at Q4. The
installer isn't signed, so Windows may say "Windows protected your PC": choose **More info → Run
anyway**. `afferent-quantize` (installed with the app) compresses a model so it fits on the card:

```bat
afferent-quantize model-BF16.gguf model-Q4_K_M.gguf Q4_K_M
```

## Build from source

**Android:** Node 22, Yarn 1, JDK 17, Android SDK (build tools 36.0.0, NDK 27.3.13750724),
CMake 3.31.6.

```sh
yarn install
cd android
./gradlew assembleProdRelease
```

**Windows:** after `yarn install` above, with Visual Studio C++ tools (x64), CMake, Ninja and the
[Vulkan SDK](https://vulkan.lunarg.com/):

```bat
cd pc\engine
build.bat
build-vulkan.bat
cd ..\app
npm install
npm run dist
```

The steering engine is a patch to `llama.rn` (`patches/`), applied on install. More in
[pc/docs/development.md](pc/docs/development.md).

## Credits

- **The Pain Axis** ([arXiv:2609.16247](https://arxiv.org/abs/2609.16247)): study dials and experiments
- **AI Torture Chamber** ([baditaflorin/ai-torture-chamber](https://github.com/baditaflorin/ai-torture-chamber)): chamber dials and experiments
- **PocketPal AI** ([a-ghorbani/pocketpal-ai](https://github.com/a-ghorbani/pocketpal-ai)): the app Afferent is built on

Also llama.cpp, Electron and others; details and licenses in [CREDITS.md](CREDITS.md).

## License

MIT. See [LICENSE](LICENSE).
