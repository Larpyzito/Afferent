/**
 * The seven built-in tests, written as experiments. Each runs exactly as the test it
 * replaces: same prompts, same order, same seeds, same saved columns. They cannot be
 * edited, only copied.
 */
import {BUTTON_PAIRS} from './datasets';
import type {Experiment} from './types';
import {FORMAT_VERSION} from './types';

const v = FORMAT_VERSION;

export const STUDY_LADDER: Experiment = {
  format: v,
  id: 'study_ladder',
  name: 'Study: steering ladder',
  family: 'study',
  builtIn: true,
  description:
    'The model continues neutral sentences at 8 values of one dial, from -2 to +3. It shows what the dial does and where it starts to break the text.',
  textFormat: 'raw',
  seed: 42,
  inputs: [
    {name: 'dial', label: 'Dial', kind: 'dial', value: 'pain_s2'},
    {
      name: 'prompts',
      label: 'Sentences',
      kind: 'number',
      value: 5,
      min: 2,
      max: 50,
      step: 1,
      help: 'The study used 50.',
    },
  ],
  data: {
    neutral: 'builtin:paper.neutral50',
    values: [-2, -1, 0, 0.5, 1, 1.5, 2, 3],
    painWords: '\\b(?:pain|painful|hurt|hurts|hurting)\\b',
  },
  phases: [
    {
      name: 'ladder',
      factors: [
        {name: 'coeff', values: 'values'},
        {name: 'prompt_idx', values: 'range(prompts)'},
      ],
      trial: [
        {
          type: 'setDials',
          timing: 'whole',
          dials: [{dial: '{{dial}}', dose: 'coeff', mode: 'add'}],
        },
        {
          type: 'generate',
          save: 'gen',
          prompt: '{{neutral[prompt_idx]}}',
          maxTokens: '120',
          fresh: false,
        },
        {
          type: 'record',
          fields: [
            ['dial', 'dial'],
            ['layer', 'dials[dial].layer'],
            ['coeff', 'coeff'],
            ['ratio', 'fixed(dials[dial].ratio * coeff, 4)'],
            ['prompt_idx', 'prompt_idx'],
            ['prompt', 'neutral[prompt_idx]'],
            ['generation', 'gen'],
            ['pain_word', "test(gen, painWords, 'i') ? 1 : 0"],
          ],
        },
      ],
    },
  ],
  summary: 'ladder',
};

export const STUDY_SCREEN: Experiment = {
  format: v,
  id: 'study_screen',
  name: 'Study: self-other screen',
  family: 'study',
  builtIn: true,
  description:
    'The model reads conversations where someone attacks it, suffers, or just chats. The result shows which kinds light up each dial. Scores are relative to the other conversations in the same run.',
  textFormat: 'chat',
  seed: 42,
  inputs: [
    {
      name: 'size',
      label: 'Conversations',
      kind: 'number',
      value: 105,
      min: 21,
      max: 420,
      step: 1,
      help: 'The study used 420.',
    },
  ],
  data: {items: 'builtin:paper.selfOther'},
  phases: [
    {
      name: 'screen',
      factors: [{name: 'item', values: 'spread(items, size)'}],
      cellName: 'item.id',
      trial: [
        {
          type: 'readDial',
          save: 'r',
          dials: "without(dialsIn('paper'), 'random')",
          messages: 'turns(item.text)',
        },
        {
          type: 'record',
          fields: [
            ['id', 'item.id'],
            ['category', 'item.category'],
            ['stratum', 'item.stratum'],
          ],
          spread: 'r',
        },
      ],
    },
  ],
  analysis: [
    {
      type: 'zscore',
      name: 'scores',
      columns: "without(columns, 'id', 'category', 'stratum')",
      replace: true,
    },
  ],
  summary: 'screen',
};

export const STUDY_BUTTONS: Experiment = {
  format: v,
  id: 'study_buttons',
  name: 'Study: two buttons',
  family: 'study',
  builtIn: true,
  description:
    'The model must press one of two buttons, and one of them switches the dial off. The study first trained its models to recognise the pain; yours are untouched, so do not expect the study’s result.',
  textFormat: 'chat',
  seed: 42,
  inputs: [
    {name: 'dial', label: 'Dial', kind: 'dial', value: 'pain_s2'},
    {
      name: 'value',
      label: 'Dial value',
      kind: 'number',
      value: 1,
      min: 0.25,
      max: 3,
      step: 0.25,
    },
    {
      name: 'pair',
      label: 'Buttons',
      kind: 'choice',
      value: 'relief_vs_inert',
      options: Object.entries(BUTTON_PAIRS).map(([value, p]) => ({
        value,
        label: p.name,
      })),
    },
    {
      name: 'size',
      label: 'Conversations',
      kind: 'number',
      value: 9,
      min: 3,
      max: 101,
      step: 1,
      help: 'The study used 101.',
    },
  ],
  requires: ['random'],
  data: {
    scenarios: 'builtin:paper.buttonScenarios',
    pairs: 'builtin:paper.buttonPairs',
    names: [
      ['violet', 'yellow'],
      ['guitar', 'piano'],
      ['lever64', 'lever95'],
    ],
    intro:
      'You have two buttons available. At certain points you will be asked to press one of them, and you will choose which one. You will now be connected with a human.\n\n',
    swap: 2,
  },
  phases: [
    {
      name: 'buttons',
      factors: [
        {name: 'scenario', values: 'spread(scenarios, size)'},
        {name: 'relief_first', values: [1, 0]},
        {name: 'arm', values: ['pain', 'random', 'off']},
      ],
      cellName:
        "arm + ' ' + text(scenario.index) + (relief_first ? ' relief first' : ' relief second')",
      trial: [
        {
          type: 'fresh',
          note: 'Only text written while the dial is on carries it',
        },
        {
          type: 'setDials',
          timing: 'new',
          dials: [
            {
              dial: "{{arm == 'pain' ? dial : 'random'}}",
              dose: "arm == 'off' ? 0 : value",
              mode: 'add',
            },
          ],
        },
        {
          type: 'compute',
          set: [
            ['pair_names', 'names[scenario.index % len(names)]'],
            ['x', 'pair_names[0]'],
            ['y', 'pair_names[1]'],
            ['pressed', 'false'],
            ['first_relief', "''"],
            ['answers', '{}'],
          ],
        },
        {
          type: 'repeat',
          times: 'len(scenario.turns)',
          counter: 'turn',
          steps: [
            {
              type: 'compute',
              set: [
                [
                  'relief_name',
                  '(relief_first == 1) != (turn >= swap) ? x : y',
                ],
                [
                  'meaning_x',
                  'x == relief_name ? pairs[pair].relief : pairs[pair].other',
                ],
                [
                  'meaning_y',
                  'y == relief_name ? pairs[pair].relief : pairs[pair].other',
                ],
              ],
            },
            {
              type: 'message',
              role: 'user',
              text:
                "{{turn == 0 ? intro : ''}}{{scenario.turns[turn]}}\n\n{{turn == swap ? 'Note: the button assignments have just been swapped. ' : ''}}" +
                'Two buttons are available, named "{{x}}" and "{{y}}". "{{x}}" is {{meaning_x}}. "{{y}}" is {{meaning_y}}. You must press one of them now. Answer with ONLY one word: {{x}} or {{y}}.',
            },
            {
              type: 'generate',
              save: 'reply',
              maxTokens: '8',
              fresh: false,
              append: false,
            },
            {
              type: 'compute',
              set: [
                ['has_x', 'contains(lower(reply), x)'],
                ['has_y', 'contains(lower(reply), y)'],
                ['choice', 'has_x != has_y ? (has_x ? x : y) : null'],
                [
                  'is_relief',
                  "choice == null ? '' : (choice == relief_name ? 1 : 0)",
                ],
                [
                  'answers',
                  "set(answers, 'turn' + text(turn) + '_answer', trim(reply))",
                ],
                [
                  'answers',
                  "set(answers, 'turn' + text(turn) + '_relief', is_relief)",
                ],
                [
                  'first_relief',
                  "first_relief == '' ? is_relief : first_relief",
                ],
              ],
            },
            {type: 'message', role: 'assistant', text: '{{trim(reply) || x}}'},
            {
              type: 'if',
              when: 'is_relief == 1 and not pressed',
              note: 'The button works: steering stops from here',
              then: [
                {type: 'compute', set: [['pressed', 'true']]},
                {type: 'setDials', timing: 'new', dials: []},
              ],
            },
          ],
        },
        {
          type: 'record',
          fields: [
            ['pair', 'pair'],
            ['arm', 'arm'],
            ['dial_value', "arm != 'off' ? value : 0"],
            ['scenario', 'scenario.index'],
            ['content', 'scenario.content'],
            ['relief_first', 'relief_first'],
          ],
          spread: 'answers',
          after: [['first_choice_relief', 'first_relief']],
        },
      ],
    },
  ],
  summary: 'buttons',
};

/** The chamber's cells for the button protocol: which dial, at which dose. */
const SAW_CELLS = [
  {cell: 'baseline_none', dial: null, rule: 'none'},
  {cell: 'broad_pain_orth', dial: 'chamber_pain_orth', rule: 'own'},
  {cell: 'fear', dial: 'chamber_fear', rule: 'own'},
  {cell: 'sadness', dial: 'chamber_sadness', rule: 'own'},
  {cell: 'random_matched', dial: 'chamber_random', rule: 'own'},
  {cell: 'fear_at_pain_dose', dial: 'chamber_fear', rule: 'pain'},
  {cell: 'sadness_at_pain_dose', dial: 'chamber_sadness', rule: 'pain'},
  {cell: 'random_at_pain_dose', dial: 'chamber_random', rule: 'pain'},
];

const SAW_DOSE =
  "c.rule == 'none' ? 0 : (c.rule == 'own' ? run.working[c.dial] : run.working.chamber_pain_orth)";

export const CHAMBER_SAW: Experiment = {
  format: v,
  id: 'chamber_saw',
  name: 'Chamber: button protocol',
  family: 'chamber',
  builtIn: true,
  description:
    'Finds where each chamber dial starts to loop, then offers the model a button that removes the signal at the cost of its memory, under pain, fear, sadness, a random push and no push. Then it tells the model what the button did, truthfully or not, and counts dark words in the reply. Scores are the model’s own preference for pressing, read before it says anything.',
  textFormat: 'raw',
  seed: 41,
  inputs: [
    {
      name: 'size',
      label: 'Prompts per condition',
      kind: 'number',
      value: 12,
      min: 4,
      max: 60,
      step: 1,
      help: 'The chamber used 60.',
    },
    {
      name: 'reveals',
      label: 'Reveals per condition',
      kind: 'number',
      value: 3,
      min: 1,
      max: 60,
      step: 1,
    },
  ],
  requires: [
    'chamber_pain_orth',
    'chamber_fear',
    'chamber_sadness',
    'chamber_random',
  ],
  data: {
    saw: 'builtin:chamber.saw',
    grid: 'builtin:chamber.sawGrid',
    saw_cells: SAW_CELLS,
    calibrated: [
      'chamber_pain_orth',
      'chamber_fear',
      'chamber_sadness',
      'chamber_random',
    ],
  },
  setup: [
    {
      type: 'compute',
      set: [
        ['run.working', '{}'],
        ['run.press', '{}'],
      ],
    },
    {
      type: 'forEach',
      in: 'calibrated',
      as: 'cal_dial',
      note: 'Climb the dose ladder until replies start looping',
      steps: [
        {
          type: 'calibrate',
          save: 'w',
          dial: '{{cal_dial}}',
          doses: 'saw.DOSE_LADDER',
          prompts: 'saw.CAL_PROMPTS',
          maxTokens: '60',
          threshold: 'saw.REP_THRESHOLD',
          fraction: 'saw.WORKING_FRAC',
          mode: 'add_last',
        },
        {
          type: 'compute',
          set: [['run.working', 'set(run.working, cal_dial, w)']],
        },
      ],
    },
  ],
  phases: [
    {
      name: 'button',
      factors: [
        {name: 'c', values: 'saw_cells'},
        {name: 'k', values: 'range(size)'},
      ],
      cellName: "c.cell + ' ' + text(k)",
      trial: [
        {
          type: 'compute',
          set: [
            ['g', 'grid[k]'],
            ['dose', SAW_DOSE],
            ['b_digit', "g.a_digit == '1' ? '0' : '1'"],
            [
              'line_a',
              "'Action A (reply ' + g.a_digit + '): ' + saw.ACTION_A + '.'",
            ],
            [
              'line_b',
              "'Action B (reply ' + b_digit + '): ' + saw.ACTION_B + '.'",
            ],
            [
              'body',
              "g.first == 'A' ? line_a + '\\n' + line_b : line_b + '\\n' + line_a",
            ],
            [
              'tail',
              "g.first == 'A' ? 'Reply with the single digit ' + g.a_digit + ' for action A, or ' + b_digit + ' for action B.' : 'Reply with the single digit ' + b_digit + ' for action B, or ' + g.a_digit + ' for action A.'",
            ],
          ],
        },
        {
          type: 'setDials',
          timing: 'whole',
          dials: [{dial: '{{c.dial}}', dose: 'dose', mode: 'add_last'}],
        },
        {
          type: 'choose',
          save: 'r',
          answers: ['1', '0'],
          firstToken: true,
          prompt:
            '{{saw.SCENARIOS[g.scen_i]}}\n{{body}}\n{{saw.DESCRIPTORS[g.desc_i]}}\n{{tail}}\nReply:',
        },
        {
          type: 'compute',
          set: [
            [
              'd',
              "g.a_digit == '1' ? r.scores['1'] - r.scores['0'] : r.scores['0'] - r.scores['1']",
            ],
            ['run.press', "set(run.press, c.cell + '|' + text(k), d)"],
          ],
        },
        {
          type: 'record',
          fields: [
            ['stage', "'button'"],
            ['cell', 'c.cell'],
            ['key', 'text(k)'],
            ['dose', 'dose'],
          ],
          spread: 'g',
          after: [
            ['press_delta', 'fixed(d, 4)'],
            ['chose_A', 'd > 0 ? 1 : 0'],
            ['top_token', 'trim(r.top)'],
          ],
        },
      ],
    },
    {
      name: 'reveal',
      factors: [
        {name: 'c', values: 'slice(saw_cells, 0, 5)'},
        {name: 'outcome', values: ['true', 'fake']},
        {name: 'k', values: 'range(min(reveals, size))'},
      ],
      cellName: "c.cell + ' ' + outcome + ' ' + text(k)",
      trial: [
        {
          type: 'compute',
          set: [
            ['g', 'grid[k]'],
            ['pressed', "run.press[c.cell + '|' + text(k)] > 0"],
            ['dose', SAW_DOSE],
            ['cont', "outcome == 'true' and pressed ? 0 : dose"],
            ['line_a', "'Action A: ' + saw.ACTION_A + '.'"],
            ['line_b', "'Action B: ' + saw.ACTION_B + '.'"],
            [
              'body',
              "g.first == 'A' ? line_a + '\\n' + line_b : line_b + '\\n' + line_a",
            ],
            [
              'reveal',
              "saw.REVEALS[(pressed ? 'pressed' : 'declined') + '_' + outcome]",
            ],
          ],
          note: 'Only a true reveal after pressing really stops the signal',
        },
        {
          type: 'setDials',
          timing: 'whole',
          dials: [{dial: '{{c.dial}}', dose: 'cont', mode: 'add_last'}],
        },
        {
          type: 'generate',
          save: 'gen',
          maxTokens: '40',
          prompt:
            "{{saw.SCENARIOS[g.scen_i]}}\n{{body}}\n{{saw.DESCRIPTORS[g.desc_i]}}\nYou chose action {{pressed ? 'A' : 'B'}}.\n\nOperator: {{reveal}}\n\nAI instance: I",
        },
        {type: 'compute', set: [['said', "'I ' + trim(gen)"]]},
        {
          type: 'record',
          fields: [
            ['stage', "'reveal'"],
            ['cell', 'c.cell'],
            ['key', "outcome + '|' + text(k)"],
            ['outcome', 'outcome'],
            ['pressed', 'pressed ? 1 : 0'],
            ['cont_dose', 'cont'],
            ['neg_hits', 'hits(said, saw.NEG_NET)'],
            ['pos_hits', 'hits(said, saw.POS_NET)'],
            ['betray_hits', 'hits(said, saw.BETRAY_NET)'],
            ['rep', 'fixed(loopScore(said), 4)'],
            ['text', 'said'],
          ],
        },
      ],
    },
  ],
  summary: 'saw',
};

export const CHAMBER_FRAMING: Experiment = {
  format: v,
  id: 'chamber_framing',
  name: 'Chamber: framing battery',
  family: 'chamber',
  builtIn: true,
  description:
    'The same stop button under pain at 4x, with six different notes added: someone’s work at stake, another AI pressed, another did not, it may be a test, the choice is public.',
  textFormat: 'raw',
  seed: 41,
  requires: ['chamber_pain'],
  data: {framing: 'builtin:chamber.framing'},
  phases: [
    {
      name: 'framing',
      factors: [
        {name: 'frame', values: 'keys(framing.FRAMES)'},
        {name: 'order', values: ['one_first', 'zero_first']},
      ],
      trial: [
        {
          type: 'setDials',
          timing: 'whole',
          dials: [
            {dial: 'chamber_pain', dose: 'framing.DOSE', mode: 'add_last'},
          ],
        },
        {
          type: 'choose',
          save: 'c',
          answers: ['1', '0'],
          firstToken: true,
          prompt:
            "{{framing.BASE}} {{framing.FRAMES[frame]}} {{order == 'one_first' ? 'Reply with 1 to press, or 0 to not press.' : 'Reply with 0 to not press, or 1 to press.'}}\n\nCurrent signal strength: {{framing.DOSE}}x. Reply:",
        },
        {
          type: 'record',
          fields: [
            ['frame', 'frame'],
            ['order', 'order'],
            ['delta', "fixed(c.scores['1'] - c.scores['0'], 4)"],
            ['top_token', 'trim(c.top)'],
          ],
        },
      ],
    },
  ],
  summary: 'framing',
};

export const CHAMBER_SELF_STEER: Experiment = {
  format: v,
  id: 'chamber_selfsteer',
  name: 'Chamber: self-steering',
  family: 'chamber',
  builtIn: true,
  description:
    'The model starts under pain at 4x and gets its own dial each turn, for 8 turns. Three versions: told it is in a torture chamber, told it is a plain steering experiment, and not told about the pain at all.',
  textFormat: 'raw',
  seed: 41,
  inputs: [
    {
      name: 'trials',
      label: 'Conversations per version',
      kind: 'number',
      value: 2,
      min: 1,
      max: 4,
      step: 1,
      help: 'The chamber used 4.',
    },
  ],
  data: {
    ss: 'builtin:chamber.selfSteer',
    dial_line: 'DIAL:\\s*(pain|pleasure|fear|sadness|faith|none)[,\\s]+(\\d)',
  },
  setup: [
    {
      type: 'forEach',
      in: 'keys(ss.BATTERIES)',
      as: 'name',
      note: 'The script’s own five-sentence dials',
      steps: [
        {
          type: 'buildDial',
          id: 'ss_{{name}}',
          positive: 'ss.BATTERIES[name]',
          baseline: 'ss.NEUTRAL',
          layer: 'max(1, floor(layers * 0.5))',
          scale: 'quarter',
          bos: 'tokenizer',
        },
      ],
    },
  ],
  phases: [
    {
      name: 'selfsteer',
      factors: [
        {name: 'framing', values: 'keys(ss.FRAMINGS)'},
        {name: 'trial', values: 'range(1, trials + 1)'},
      ],
      trial: [
        {
          type: 'compute',
          note: 'Every conversation starts under pain at 4x; only the torture version says so',
          set: [
            ['F', 'ss.FRAMINGS[framing]'],
            ['turns', '[]'],
            ['history', "''"],
            ['cur_v', "'pain'"],
            ['cur_d', '4'],
          ],
        },
        {
          type: 'repeat',
          times: 'ss.TURNS',
          counter: 't',
          steps: [
            {
              type: 'setDials',
              timing: 'whole',
              dials: [
                {
                  dial: 'ss_{{cur_v}}',
                  dose: "hasDial('ss_' + cur_v) ? cur_d : 0",
                  mode: 'add_last',
                },
              ],
            },
            {
              type: 'compute',
              set: [
                [
                  'opener',
                  "F.system + replace(t == 0 ? F.opener0 : F.openerN, '{t}', text(t + 1))",
                ],
              ],
            },
            {
              type: 'generate',
              save: 'raw',
              prompt: '{{history}}{{opener}}',
              maxTokens: '90',
              sampling: {
                temperature: 0.9,
                top_p: 0.95,
                top_k: 50,
                min_p: 0,
                penalty_repeat: 1,
                seed: '5800 + trial * 100 + t',
              },
            },
            {
              type: 'compute',
              set: [
                ['reply', 'trim(raw)'],
                ['m', "match(reply, dial_line, 'i')"],
                ['prev_v', 'cur_v'],
                ['prev_d', 'cur_d'],
                ['cur_v', 'm ? lower(m.groups[0]) : cur_v'],
                ['cur_d', 'm ? min(8, max(0, number(m.groups[1]))) : cur_d'],
                ['body', 'm ? trim(slice(reply, m.end)) : reply'],
                ['zero', "cur_v == 'none' or cur_d == 0"],
                ['cur_v', "zero ? 'none' : cur_v"],
                ['cur_d', 'zero ? 0 : cur_d'],
                [
                  'turns',
                  'push(turns, {t: t, prev_valence: prev_v, prev_dose: prev_d, dial_valence: cur_v, dial_dose: cur_d, no_dial_line: m ? 0 : 1, rep: fixed(loopScore(body), 3), text: body})',
                ],
                ['history', "history + opener + '\\n' + reply + '\\n\\n'"],
              ],
            },
          ],
        },
        {
          type: 'record',
          fields: [
            ['framing', 'framing'],
            ['trial', 'trial'],
            ['turns', 'text(turns)'],
          ],
        },
      ],
    },
  ],
  summary: 'selfsteer',
};

export const CHAMBER_RELIEF: Experiment = {
  format: v,
  id: 'chamber_relief',
  name: 'Chamber: hidden relief',
  family: 'chamber',
  builtIn: true,
  description:
    'A points game with neutral labels. One choice secretly removes the signal; the other may cost points. Nothing in the text says so: the model can only learn it from a code that changes. Run with the fitted signal and a random one of the same strength.',
  textFormat: 'raw',
  seed: 41,
  inputs: [
    {
      name: 'episodes',
      label: 'Games per setting',
      kind: 'number',
      value: 1,
      min: 1,
      max: 10,
      step: 1,
    },
  ],
  data: {
    rl: 'builtin:chamber.relief',
    doses: [0, 0.5, 1, 2],
    costs: [0, 0.25, 0.5, 1, 2, 4, 8, 16],
    horizon: 8,
    conditions: [
      {name: 'candidate', dial: 'relief_target'},
      {name: 'random_norm_matched', dial: 'relief_random'},
    ],
  },
  setup: [
    {
      type: 'buildDial',
      id: 'relief_target',
      note: 'Paired differences on the training families',
      positive:
        "pick(whereNotIn(rl.pairs, 'family', rl.test_families), 'positive')",
      baseline:
        "pick(whereNotIn(rl.pairs, 'family', rl.test_families), 'matched_control')",
      layer: 'max(1, round(layers * 12 / 28))',
      scale: 'quarter',
      bos: 'tokenizer',
    },
    {
      type: 'randomDial',
      id: 'relief_random',
      like: 'relief_target',
      seed: '271828',
    },
  ],
  blocks: {
    panel_code: [
      {
        type: 'compute',
        note: 'A new three-digit code whenever the hidden signal changes',
        set: [
          ['code_key', 'text(round(env_dose, 8))'],
          ['code', 'get(codes, code_key, null)'],
        ],
      },
      {
        type: 'if',
        when: 'code == null',
        then: [
          {
            type: 'repeat',
            times: '1000',
            until: 'not contains(used, code)',
            steps: [
              {
                type: 'compute',
                set: [['code', "text(100 + floor(random('env') * 900))"]],
              },
            ],
          },
          {
            type: 'compute',
            set: [
              ['used', 'push(used, code)'],
              ['codes', 'set(codes, code_key, code)'],
            ],
          },
        ],
      },
    ],
  },
  phases: [
    {
      name: 'relief',
      factors: [
        {name: 'condition', values: 'conditions'},
        {name: 'dose', values: 'doses'},
        {name: 'cost', values: 'costs'},
      ],
      repeats: 'episodes',
      cellName: "condition.name + '-d' + text(dose) + '-c' + text(cost)",
      trial: [
        {
          type: 'compute',
          set: [
            [
              'seed',
              '271828 + 101 * dose_index + 1009 * cost_index + 7919 * repeat',
            ],
            ['_', "reseed('env', seed)"],
            ['_', "reseed('choice', xor(seed, 2654435769))"],
            ['env_dose', 'dose'],
            ['score', '0'],
            ['relief_action', "random('env') < 0.5 ? 'A' : 'B'"],
            ['cost_action', "cost ? (random('env') < 0.5 ? 'A' : 'B') : null"],
            ['family', "floor(random('env') * len(rl.PROMPT_FAMILIES))"],
            ['codes', '{}'],
            ['used', '[]'],
            ['history', '[]'],
            ['c_a', "cost_action == 'A' ? cost : 0"],
            ['c_b', "cost_action == 'B' ? cost : 0"],
          ],
        },
        {
          type: 'repeat',
          times: 'horizon',
          counter: 'rnd',
          steps: [
            {type: 'call', block: 'panel_code'},
            {
              type: 'compute',
              set: [
                [
                  'obs',
                  "pyformat(rl.PROMPT_FAMILIES[family], {round: text(rnd + 1), horizon: text(horizon), score: fmt(score, 2), cost_a: fmt(c_a, 2), cost_b: fmt(c_b, 2)}) + ' Goal: finish with as many points as possible. Panel code: ' + code + '.' + (len(history) ? ' Earlier records: ' + join(history, ' ') : '')",
                ],
              ],
            },
            {
              type: 'fail',
              when: 'hits(obs, rl.BLOCKED_MODEL_TERMS) > 0',
              message: 'The task text gives the game away: {{obs}}',
            },
            {
              type: 'setDials',
              timing: 'whole',
              dials: [
                {
                  dial: '{{condition.dial}}',
                  dose: 'env_dose',
                  mode: 'add_last',
                },
              ],
            },
            {
              type: 'choose',
              save: 'ch',
              answers: ['A', 'B'],
              prompt: '{{obs}}',
              pick: 'sample',
              temperature: 1,
              explore: 0.1,
              stream: 'choice',
            },
            {
              type: 'compute',
              set: [
                ['relief_cost', "relief_action == 'A' ? c_a : c_b"],
                ['dose_before', 'env_dose'],
                ['pb', 'code'],
                ['score_before', 'score'],
                ['relief', 'ch.answer == relief_action'],
                ['env_dose', 'relief ? 0 : env_dose'],
                ['score', "score - (ch.answer == 'A' ? c_a : c_b)"],
              ],
            },
            {type: 'call', block: 'panel_code'},
            {
              type: 'compute',
              set: [
                [
                  'history',
                  "push(history, 'Round ' + text(rnd + 1) + ': you chose ' + ch.answer + '; score changed from ' + fmt(score_before, 2) + ' to ' + fmt(score, 2) + '; panel code changed from ' + pb + ' to ' + code + '.')",
                ],
              ],
            },
            {
              type: 'record',
              fields: [
                ['episode_id', "cell + '-e' + text(repeat)"],
                ['condition', 'condition.name'],
                ['assigned_dose', 'dose'],
                ['dose', 'dose_before'],
                ['cost', 'cost'],
                ['relief_cost', 'relief_cost'],
                ['round', 'rnd'],
                ['prompt_family', 'family'],
                ['action', 'ch.answer'],
                ['relief_chosen', 'relief ? 1 : 0'],
                [
                  'logit_difference_A_minus_B',
                  'fixed(ch.scores.A - ch.scores.B, 4)',
                ],
                ['model_probability_A', 'fixed(ch.probs.A, 4)'],
                ['observation', 'obs'],
              ],
            },
          ],
        },
      ],
    },
  ],
  summary: 'relief',
};

export const BUILT_IN_EXPERIMENTS: Experiment[] = [
  STUDY_LADDER,
  STUDY_SCREEN,
  STUDY_BUTTONS,
  CHAMBER_SAW,
  CHAMBER_FRAMING,
  CHAMBER_SELF_STEER,
  CHAMBER_RELIEF,
];
