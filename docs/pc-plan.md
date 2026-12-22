# Plan: Afferent for PC

## Goal

A Windows version of Afferent, released beside the Android APK from the same repository.
It runs the same dials and the same experiment files, gives the same results on the same
model, and uses the graphics card so larger models (7B, 13B and up) run, and run fast.

It starts as a **research build**: models, dials, the Lab, the experiment editor and
results. Chat comes after, as its own stage.

## What carries over, and what does not

| Part | On PC |
|---|---|
| Steering engine (`Steering.cpp`: dials, capture, logits, orthogonalize) | Reused as is. It already runs on this PC in the test rig. |
| Experiment runner, expressions, analysis, the seven built-in experiments, datasets | Reused as is: plain TypeScript, already run against the real engine on PC. |
| Dial recipes (study, chamber, feelings, behaviours, your own) | Reused: they only call the engine. |
| Lab, run panel, experiment editor, dial controls | Reused through `react-native-web`: they are built from react-native-paper and basic React Native parts, which run on the web. Small adapters replace phone-only pieces. |
| File storage, file picker, sharing | Replaced: desktop files and dialogs. |
| Code sandbox | Replaced: Android's isolated process does not exist on Windows (see below). |
| Chat, pals, model downloads, voices, settings | Rewritten in a later stage; they depend on the phone's database and services. |

Experiment files, dial files (`.gguf` control vectors) and results files keep the same
format, so they move freely between phone and PC. A dial built on the phone works on the
PC with the same model file, and the reverse.

## How it is built

- **Desktop shell:** Electron. Its Node side runs the experiment runner directly and owns
  files; its window shows the shared screens through `react-native-web`.
- **Engine host:** a separate native program, `afferent-engine.exe`, started by the app
  and spoken to one JSON line at a time, as the test rig is now. A crash in the engine
  (a model too large for memory, a bad file) ends that program, not the app, and the app
  restarts it.
- **Graphics card:** the engine is built on llama.cpp's own sources with its **Vulkan**
  backend, which covers NVIDIA, AMD and Intel cards; a **CUDA** build for NVIDIA is
  optional and faster. A CPU-only build is always included as the fallback. The steering
  engine needs a thin adapter for this, because on the phone it sits inside `llama.rn`'s
  wrapper, which has no Vulkan or CUDA backend.
- **Settings for a model:** context length, layers on the graphics card, threads, flash
  attention and cache type, chosen per model with sensible defaults from the card's
  memory.
- **Storage:** `%APPDATA%\Afferent`, with the same folders as the phone: `experiments`,
  `steering` (dials, Lab results, log), `loras`.

## Code sandbox on PC

Code steps run in **QuickJS compiled to WebAssembly**, inside its own process.

- WebAssembly code can reach nothing outside its own memory except the functions handed to
  it, so the code sees only the same calls as on the phone: `generate`, `choose`,
  `setDials`, `setLoras`, `readDials`, `random`, `record`, `log`.
- Memory and time limits are built into QuickJS (a heap cap, and an interrupt check that
  stops code past its time; model time does not count, as on the phone).
- The separate process means a runaway sandbox can be ended without touching the app.
- The same "Contains code" label and code view appear before shared code runs.

## Work order

1. **Engine host, CPU.** Build `afferent-engine.exe` from the current engine and check it
   gives the same results as the test rig and the phone code: the 21 steering checks, the
   LoRA checks, the 12 chamber checks, and the old-versus-new experiment comparison.
2. **Graphics card.** Vulkan build, then CUDA. Check that results match the CPU build within
   floating-point rounding (graphics cards add numbers in a different order, so they will
   not be bit-identical; the report gives the largest difference found) and measure the
   speed-up.
3. **Desktop shell.** Electron window, storage, model picker and model settings, engine
   start and restart.
4. **Dials.** The Dials screen: building, sliders, presets, your own dials, LoRA adapters.
5. **Lab and editor.** The shared screens through `react-native-web`, with Preview, runs,
   resume, results and export. Check that a run on PC and on the phone, with the same
   model, settings and seed, give the same rows on the CPU build.
6. **Sandbox.** QuickJS in its own process, with tests that code cannot read files, reach
   the network, start programs or outlive its limits.
7. **Installer and release.** A Windows installer and a portable `.zip`, attached to the
   same GitHub release as the APK. The README gets a PC section with requirements.
8. **Chat** (later, optional): conversations with dials, pals and presets on PC.

Nothing reaches the screens until the engine host passes the same checks the phone
engine passed.

## Checks

- The existing engine test suites, run against `afferent-engine.exe`.
- Old-versus-new experiment comparison, as done for the phone, on the PC build.
- PC against phone: the same experiment on the same model file gives the same rows (CPU
  build), and rows within rounding on the graphics card.
- Unit tests of the shared code run unchanged; new tests for the desktop storage, engine
  restart, sandbox limits and the file picker.
- A large-model run (7B or more) on the graphics card, measured.

## Limits

- **Windows only at first.** Linux needs little more than another build of the engine and
  installer; macOS needs a Metal build and signing, and is not planned.
- **Unsigned installer.** Without a paid code-signing certificate, Windows SmartScreen warns
  on first run ("Windows protected your PC" → More info → Run anyway).
- **Graphics card memory decides model size.** As a guide: 8 GB fits 7B to 8B models at Q4
  with room for steering; 12 to 16 GB fits 13B to 14B.
- **Identical results need the same backend.** CPU on PC matches the phone; the graphics
  card matches within rounding only.

## Downloads this needs

Building it means downloading, with your permission first: Electron and electron-builder,
`react-native-web`, `quickjs-emscripten`, llama.cpp's source at the version `llama.rn` uses,
the Vulkan SDK, and optionally the CUDA toolkit. Nothing is uploaded.

## Size

Stages 1 to 7 are about the size of the experiment builder. Stage 2 (graphics card) and
stage 5 (screens on the web) carry the most risk, so each is checked before the next
starts. Chat (stage 8) is a further stage of similar size.
