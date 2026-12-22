# Plan: experiment builder

## Scope rule

The builder places no restrictions on what an experiment studies or says: no content
filtering of prompts or replies, no blocked topics, no limits on dials, doses or
framings beyond the values the experimenter sets, and no warnings about the subject of an
experiment. The only limits are technical. They protect the phone, its data and long
runs, and every one of them can be set by the experimenter:

- the code sandbox: no access to files, data, the network or other apps,
- the run budget and the Stop button,
- the format check.

## Goal

Build new Lab experiments on the phone from basic steps, instead of only adjusting the
seven built-in ones. The seven become ready-made templates in the same format, so any of
them can be copied and changed. The originals stay locked.

An experiment is a small file: what varies between conditions, what happens in each trial,
step by step, and how the results are summarised. The app runs it with the same engine,
dials and logging the built-in tests use.

## What an experiment contains

| Part | What it holds |
|---|---|
| About | Name, description, author, format version |
| Conditions | Factors crossed into a grid, e.g. dial × dose × framing. Each combination is a cell. |
| Trial | The ordered list of steps run for each cell, repeated N times |
| Variables | Values set before or during a trial: text, numbers, lists |
| Analysis | Which numbers to summarise per cell, comparisons between cells, and optional hypotheses with decision rules |
| Settings | Seed, reply budget, model format (plain text or chat), required dials |

## Steps

Each step does one thing and can save what it produced to a variable.

| Step | What it does | Example in the existing tests |
|---|---|---|
| Set dials | Choose dials, doses and mode (every position or last position). Doses can come from a condition or a variable. | Every test |
| Set LoRA | Switch adapters and their strength | none yet |
| Fresh start | Clear the model's memory of the conversation | Every chamber script call |
| Add message | Add system, user or assistant text, with `{{variables}}` filled in | Reveal messages, self-steering openers |
| Generate | The model writes a reply: length, sampling, seed, stop words | Ladder, reveals, self-steering |
| Choose | One forward pass, scores for a set of answers, picked greedily or by sampling | Button protocol, framing, hidden relief |
| Read dial | How strongly a text lights up a dial | Self-other screen |
| Measure text | Word-list counts, loop score, length, or a pattern pulled out of the text | Pain words, mood nets, the DIAL line |
| Compute | Arithmetic and logic on variables | Working dose = 0.6 × calibrated dose |
| If | Run some steps only when a condition holds | Pressed → reveal A, otherwise reveal B |
| Repeat | Run steps N times, or until a condition holds | 8 self-steering turns, the relief rounds |
| Calibrate | Climb a dose ladder until replies loop, then keep a fraction | Button protocol stage 1 |
| Record | Save chosen variables as a result row | Every test |
| Code | Run your own JavaScript in the sandbox, with the same powers as the other steps | Anything the steps above do not cover |

That is enough to rebuild all seven tests. Hidden relief, for example, is a Repeat over
rounds, with variables holding the score, the secret relief choice and the panel code, plus
Choose, Compute and If steps.

## How it runs

- **Interpreter:** a new `src/services/experiments/` runs the steps in order with the existing
  native calls: `set`, `logits`, `capture`, `project` and completion. The steering engine
  itself does not change.
- **Expressions:** conditions and arithmetic use `expr-eval`, which the app already includes. It
  has no access to anything outside the experiment's variables.
- **Text templates:** use `mustache`, also already included.
- **Seeding:** every random choice draws from one seeded generator per trial, so a run can be
  repeated exactly on the same model.
- **Resume:** each result row has a key made from cell, repeat and step, so a stopped run
  continues where it left off, as the built-in tests do now.
- **Budget:** a cap on replies and model calls per run, checked before starting, with a time
  estimate.
- **Format check:** before running, the app checks the file for unknown steps, missing
  variables, dials this model does not have and endless loops without a cap, and says
  exactly where the problem is.

## Code step and sandbox

For anything the built-in steps cannot express, a Code step runs your own JavaScript.

- **Interpreter:** a fresh Hermes engine for each Code step, separate from the app's own. Hermes
  is the JavaScript engine the app already ships, so nothing is downloaded or added; it was
  chosen over QuickJS for that reason.
  The code sees only what the experiment hands it:
  - `vars`: read and write experiment variables,
  - `generate(messages or text, settings)`,
  - `choose(prompt, answers)`,
  - `setDials(list)` and `setLora(list)`,
  - `readDial(text, dial)`,
  - `random()`: the experiment's seeded generator, so code-driven runs repeat exactly,
  - `record(row)`.
- **Isolated process:** the interpreter runs in a separate Android process marked as isolated,
  the mechanism Chrome uses for web pages. Android itself denies it file storage,
  permissions and system services.
- **Model work:** code asks the main app for it over a message channel. The app checks each
  request the same way it checks steps, then runs it on the engine. The model, the dials
  and all files stay on the app's side.
- **Limits:** each run has a memory cap and a time limit, both adjustable. Code that hits one
  is stopped and reported with the line it was on. If the process misbehaves, the app ends it
  and starts a fresh one; the run resumes from its last saved row.
- **Shared files:** experiments containing Code steps show a "contains code" label before they
  are opened, along with the code itself.
- **What this does not cover:** code can use as much model time as its budget allows, and it can
  compute wrong results. A request the engine cannot handle could crash the app, though not the
  phone, which is why every request is checked first.

## On the phone

- **Lab screen:** your experiments are listed beside the built-in ones. Every built-in one has
  "Copy and edit".
- **Editor:**
  - Steps appear as a list of cards. Add, reorder, duplicate or delete them.
  - Each step type has its own small form.
  - Conditions are a table of factors.
  - Repeat and If steps show their contents indented.
- **Dry run:** walks the whole experiment without the model and shows the exact prompts each
  cell would get, so mistakes are found before a long run.
- **Import and export:** an experiment is one JSON file you can share, edit on a PC, or
  publish on GitHub.
- **Results:** a summary on screen from the Analysis part, and CSV and JSON export with every
  row and the experiment file used, so a result is never separated from what produced it.

## Analysis blocks

- Mean per cell with a 95% bootstrap interval
- Difference between two cells with an interval
- Rate of an outcome (e.g. chose relief) per cell
- Optional pre-registration: hypotheses and their decision rules are frozen before data
  collection, with a fingerprint saved with the results, as the chamber's button
  protocol does. Verdicts are applied after the run.

## Work order

1. **Format and interpreter, no screens.** Define the file format, write the interpreter and
   its tests. Rebuild the steering ladder and framing battery in the new format.
2. **All seven as templates.** Rebuild the remaining five. On the PC test rig, each
   rebuilt version must produce the same rows as the current hand-written version given the
   same seed. Where the scripts' own random numbers are involved, the same rows as today's
   app version. Then the hand-written versions are retired.
3. **Editor and dry run** on the phone, with import and export.
4. **Analysis blocks and pre-registration.**
5. **Code step and sandbox:** a separate Hermes engine in an isolated process, the message channel, limits,
   and tests that code cannot read files, reach the app's data or outlive its limits.
6. **Guide:** a short document on the format with one worked example, and one using a Code
   step, for anyone reading the repository.

Steps 1 and 2 carry most of the risk, so they come first. Nothing reaches the screens until
the rebuilt tests match the current ones.

## Checks

- Unit tests for each step type, the expression rules, templating, seeding, resume and the
  format check, including files written wrong on purpose.
- The equivalence tests in step 2, run on the PC rig with the real engine.
- A built-in test, copied without changes, gives the same results as the original.
- Dry run output matches the prompts actually sent during a real run.
- Type check, and the existing tests, compared against the untouched code as now.
- Sandbox tests on the phone: code that tries to open a file, read app data, or loop
  forever is refused or stopped, and the app keeps running.

## Limits

- **One model at a time:** a single experiment cannot switch models mid-run, because loading
  one takes too long on a phone.
- **Phone speed:** a large grid with long replies can take hours, and the time estimate will
  say so up front.

## Size

This is about the size of everything added to the app so far, mostly in steps 1 and 3, plus
about a week for the Code step and sandbox.
