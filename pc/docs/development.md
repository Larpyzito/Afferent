# Windows version: development notes

## Layout

- `engine/`: `afferent-engine.exe`, built from the same patched `llama.rn` sources as the Android
  app (`../../node_modules/llama.rn/cpp`), in a CPU build and a Vulkan build. It speaks one JSON
  object per line on standard input and output; see the top of `host.cpp`.
  `afferent-quantize.exe` makes smaller copies of models.
- `app/`: the Electron app. `main/` starts the engine (restarting it if it crashes) and the code
  sandbox (QuickJS in its own process). `renderer/` shows the Android app's own screens through
  React Native Web; `renderer/shims/` stands in for the phone-only parts (files, storage, picker,
  alerts, back button, sandbox).

## Building

```bat
cd engine
build.bat           & rem CPU engine, into build\
build-vulkan.bat    & rem Vulkan engine, into build-vulkan\ (needs the Vulkan SDK)
cd ..\app
npm install
npm start           & rem run from source
npm run dist        & rem installer and portable zip, into release\
```

Settings, dials, experiments and results are kept in `%APPDATA%\Afferent`.

## Checks

- `engine/tests/suites`: the Android engine's steering, LoRA and chamber checks, run against
  `afferent-engine.exe` through `engine/tests/rigshim.js`. All pass on the CPU and Vulkan builds.
- `engine/tests/compare`: the built-in experiments against the hand-written tests they replaced;
  identical rows on the CPU build, the same choices on the graphics card (scores within rounding).
- `engine/tests/bench`: speed, and a dial at several strengths.
