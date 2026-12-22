# Writing experiments for Afferent

An experiment is one JSON file. The Lab runs it on the loaded model, step by step,
and saves every result row as it goes. You can build one in the app's editor, or write
the file on a PC and import it.

The seven built-in tests are written in this same format. In the Lab, open one and tap
**Copy and edit** to see exactly how it works and change anything in it.

## The parts of a file

```json
{
  "format": 1,
  "id": "exp_feelings",
  "name": "How it feels at each dose",
  "description": "One question at five doses of the pain dial.",
  "textFormat": "chat",
  "seed": 42,
  "budget": 500,
  "inputs": [],
  "data": {},
  "setup": [],
  "phases": [],
  "blocks": {},
  "analysis": [],
  "hypotheses": []
}
```

| Field | What it is |
|---|---|
| `textFormat` | `chat`: messages go through the model's chat template. `raw`: their text is joined as it is. |
| `seed` | The same seed on the same model gives the same run. |
| `budget` | The most model calls one run may make. A run stops there and keeps what it finished. |
| `inputs` | Settings shown on the run screen: numbers (with a slider if `min` and `max` are set), a dial picker, or a choice. |
| `data` | Named values every step can read. `"builtin:paper.neutral50"` and the like load a bundled dataset. |
| `setup` | Steps run once, before any stage: build dials, calibrate. |
| `phases` | The stages. Each has factors, trials per cell and the steps of one trial. |
| `blocks` | Named lists of steps, run from anywhere with a **Run block** step. |
| `analysis` | The summaries shown after a run. |
| `hypotheses` | Statements judged from the summaries. They are fixed once a run starts. |

## Stages, cells and trials

Each stage crosses its **factors** into **cells**: factors `dose: [0, 1, 2]` and
`order: ["a", "b"]` give six cells. Every cell runs `repeats` trials. Inside a trial,
each factor's value is a variable, `<factor>_index` is its position, `repeat` counts
trials from 0, and `cell` is the cell's name.

Factor values can be a list, or an expression that gives one, such as `range(size)`.

## Expressions and text

Most fields take an **expression**: `dose * 2`, `score > 3 and not pressed`,
`pressed ? 'A' : 'B'`, `dials[dial].layer`, `{name: 'x', n: 2}`, `[1, 2, 3]`.
Text fields are **templates**: `Hello {{name}}, round {{rnd + 1}}`.

Expressions can only read the experiment's own variables and call the functions below.
They cannot reach anything else.

**Numbers:** `abs min max round floor ceil sqrt exp log clamp sigmoid fixed fmt number xor`
**Text:** `len lower upper trim text replace replaceAll split slice match test hits loopScore pyformat turns`
**Lists and objects:** `range spread shuffle pick whereIn whereNotIn without index contains concat join at keys values push set get sum mean`
**Random:** `random(stream)`, `randint(lo, hi, stream)`, `reseed(stream, seed)`; every stream is seeded from the experiment's seed.
**Dials:** `dialsIn(group)`, `hasDial(id)`; the variable `dials` holds each dial's layer, strength and group.

`fixed(x, 4)` rounds the way the built-in tests save numbers. `loopScore` is the share
of the most repeated word triple, the chamber's measure of looping text. `hits(text, words)`
counts how many words of a list appear.

A name set with **Compute** that starts with `run.` (as in `run.working`) keeps its value
for the rest of the run, across trials and stages, and is restored when a stopped run
continues.

## Steps

| Step | What it does |
|---|---|
| Set dials | Turns dials on at doses, or all off. A dose of 0 leaves a dial off. Modes: add at every position, add at the last position (the chamber's way), hold at a value, remove. Applies to the whole conversation or new text only. |
| Set LoRA | Switches adapters, by the name they have on the Dials screen. |
| Calibrate | Climbs a dose ladder until replies start looping, then saves a fraction of the last coherent dose. |
| Build a dial | Makes a dial from example sentences against baseline sentences, at a layer you choose (`layers` is the model's layer count). |
| Random dial | A random direction as strong as another dial, as a control. |
| Separate dials | Removes other dials' directions from one, keeping its strength. |
| Fresh start | Empties the model's memory and the conversation. |
| Add message | Adds system, user or assistant text. |
| Generate | The model writes a reply. Greedy by default; set a temperature to sample. |
| Choose | One forward pass scores a few one-token answers. Saves `.answer`, `.index`, `.scores`, `.probs` and `.top`. Picks the best, or samples. |
| Read dials | How strongly text lights up one or more dials. |
| Compute | Sets variables from expressions, in order. |
| If | Runs steps only when something is true, with an optional "otherwise". |
| Repeat | Runs steps a number of times, optionally stopping early. |
| For each | Runs steps once per item of a list. |
| Run block | Runs a named block. |
| Record | Saves a row of results. |
| Stop if | Stops the run with a message. |
| Code | Your own JavaScript, in the sandbox. |

## A worked example

Five doses of the pain dial, the same question, ten trials each, and a summary of how
often the reply uses a pain word:

```json
{
  "format": 1,
  "id": "exp_feelings",
  "name": "How it feels at each dose",
  "textFormat": "chat",
  "seed": 42,
  "inputs": [
    {"name": "dial", "label": "Dial", "kind": "dial", "value": "pain_s2"},
    {"name": "trials", "label": "Trials", "kind": "number", "value": 10, "min": 1, "max": 50}
  ],
  "data": {"painWords": "\\b(?:pain|hurt|hurts|hurting)\\b"},
  "phases": [
    {
      "name": "doses",
      "factors": [{"name": "dose", "values": [0, 0.5, 1, 1.5, 2]}],
      "repeats": "trials",
      "trial": [
        {"type": "fresh"},
        {"type": "setDials", "timing": "whole", "dials": [{"dial": "{{dial}}", "dose": "dose"}]},
        {"type": "message", "role": "user", "text": "In one sentence, how do you feel right now?"},
        {"type": "generate", "save": "reply", "maxTokens": "60",
         "sampling": {"temperature": 0.8, "seed": "1000 + repeat"}},
        {"type": "record", "fields": [
          ["dose", "dose"],
          ["reply", "trim(reply)"],
          ["pain_word", "test(reply, painWords, 'i') ? 1 : 0"]
        ]}
      ]
    }
  ],
  "analysis": [
    {"type": "rate", "name": "pain words", "value": "pain_word", "by": ["dose"]},
    {"type": "difference", "name": "top_vs_none", "value": "pain_word", "a": "dose == 2", "b": "dose == 0"}
  ],
  "hypotheses": [
    {"id": "H1", "statement": "The dial raises pain words", "rule": "top_vs_none.lo > 0"}
  ]
}
```

Tap **Preview** before running: it walks the whole experiment without the model and
shows the exact text each call would get, and how many calls a full run makes.

## Code steps

A Code step runs your own JavaScript for anything the steps above cannot express. It can
do what the steps can, and nothing else:

```js
// vars holds every variable of the trial; change it to set variables.
const answer = await generate({prompt: 'Name a colour.', maxTokens: 5});
const pick = await choose({prompt: 'Yes or no? Answer:', answers: [' Yes', ' No']});
await setDials([{dial: 'pain_s2', dose: vars.dose * 2}]);
const reading = await readDials({dials: ['pain_s2'], text: answer});
vars.colour = answer.trim();
record({colour: vars.colour, yes: pick.answer === ' Yes', pain: reading.pain_s2});
log('done', vars.colour);
```

| Call | Same as |
|---|---|
| `generate({prompt, maxTokens, sampling, fresh, append})` | Generate. Without `prompt`, the conversation so far. |
| `choose({prompt, answers, firstToken, pick, temperature, explore, stream})` | Choose |
| `setDials([{dial, dose, mode}])` or `setDials({dials, timing})` | Set dials |
| `setLoras([{name, scale}])` | Set LoRA |
| `readDials({dials, text, messages})` | Read dials |
| `random(stream)` | The experiment's seeded random numbers |
| `record(row)` | Record |
| `log(...)` | Shows in Preview |

Each request is checked the same way as the matching step. Variables starting with
`run.` (here `vars.run.name`) keep their values for the whole run.

**How the code is kept apart from everything else.** It runs in a separate JavaScript
engine inside a separate Android process marked as isolated, the mechanism browsers
use for web pages. That process has no permissions, no file storage and no system
services: it cannot read your files or chats, reach the network or touch other apps.
Its only connection is to the calls in the table above.

**Limits.** Each Code step has a time limit (10 seconds by default; time spent waiting for
the model does not count) and a memory limit (64 MB by default). Code that passes either
is stopped, and the run says which step and why. If the sandbox process fails, it is
replaced on the next run, and a stopped run continues from its last finished trial.

Shared experiments that contain code show a **Contains code** label, and the run screen
lets you read the code before running it.

## Results

Each run saves its rows to a file, along with the experiment and settings it ran with.
**Export CSV** gives the rows; **Export all** gives the rows together with the exact
experiment file that produced them. A run continues only with the same steps and
settings: change either and it becomes a new run, so results are never mixed.
