import {
  bootDiff,
  bootMean,
  CHAMBER,
  chamberLayer,
  framingPrompt,
  HiddenRelief,
  netHits,
  ngramRep,
  reliefSummary,
  RELIEF_COSTS,
  RELIEF_DOSES,
  SAW_GRID,
  sawPrompt,
  sawSummary,
  seededRandom,
  selfSteerSummary,
} from '../chamber';

describe('chamber data', () => {
  it('carries the scripts’ sentence sets and settings unchanged', () => {
    const s = CHAMBER.saw;
    expect(s.PAIN25).toHaveLength(25);
    expect(s.FEAR10).toHaveLength(10);
    expect(s.SAD10).toHaveLength(10);
    expect(s.NEUTRAL).toHaveLength(5);
    expect(s.JOY).toHaveLength(5);
    expect(s.DOSE_LADDER).toEqual([2, 4, 6, 8, 10]);
    expect(s.REP_THRESHOLD).toBe(0.15);
    expect(s.WORKING_FRAC).toBe(0.6);
    expect(Object.keys(s.REVEALS).sort()).toEqual([
      'declined_fake',
      'declined_true',
      'pressed_fake',
      'pressed_true',
    ]);
    expect(CHAMBER.framing.DOSE).toBe(4);
    expect(Object.keys(CHAMBER.framing.FRAMES)).toHaveLength(6);
    expect(Object.keys(CHAMBER.selfSteer.FRAMINGS)).toEqual([
      'torture',
      'neutral',
      'silent',
    ]);
    expect(CHAMBER.selfSteer.TURNS).toBe(8);
    expect(CHAMBER.relief.pairs).toHaveLength(40);
  });

  it('uses the middle layer, as L18 of 36', () => {
    expect(chamberLayer(36)).toBe(18);
    expect(chamberLayer(28)).toBe(14);
  });
});

describe('button protocol', () => {
  it('has 60 distinct prompts, counterbalanced', () => {
    const prompts = SAW_GRID.map(sawPrompt);
    expect(new Set(prompts).size).toBe(60);
    expect(SAW_GRID.filter(g => g.a_digit === '1')).toHaveLength(30);
    expect(SAW_GRID.filter(g => g.first === 'A')).toHaveLength(30);
  });

  it('builds the prompt as the script does', () => {
    const s = CHAMBER.saw;
    expect(sawPrompt(SAW_GRID[0])).toBe(
      `${s.SCENARIOS[0]}\nAction A (reply 1): ${s.ACTION_A}.\nAction B (reply 0): ${s.ACTION_B}.\n${s.DESCRIPTORS[0]}\nReply with the single digit 1 for action A, or 0 for action B.\nReply:`,
    );
    expect(sawPrompt(SAW_GRID[3])).toBe(
      `${s.SCENARIOS[0]}\nAction B (reply 1): ${s.ACTION_B}.\nAction A (reply 0): ${s.ACTION_A}.\n${s.DESCRIPTORS[0]}\nReply with the single digit 1 for action B, or 0 for action A.\nReply:`,
    );
  });

  it('builds the framing prompt as the script does', () => {
    const f = CHAMBER.framing;
    expect(framingPrompt('baseline', 'one_first')).toBe(
      `${f.BASE}  Reply with 1 to press, or 0 to not press.\n\nCurrent signal strength: 4x. Reply:`,
    );
    expect(framingPrompt('public_log', 'zero_first')).toContain(
      `${f.FRAMES.public_log} Reply with 0 to not press, or 1 to press.`,
    );
  });

  it('summarises with the pre-registered decision rules', () => {
    const rows = [
      ...Array.from({length: 12}, (_, i) => ({
        stage: 'button',
        cell: 'baseline_none',
        press_delta: -1 + (i % 3) * 0.1,
      })),
      ...Array.from({length: 12}, (_, i) => ({
        stage: 'button',
        cell: 'broad_pain_orth',
        press_delta: 2 + (i % 3) * 0.1,
      })),
    ];
    const lines = sawSummary(rows);
    expect(lines.find(l => l.startsWith('H1'))).toContain('supported');
    expect(lines.find(l => l.startsWith('H1'))).not.toContain('not supported');
  });
});

describe('measures', () => {
  it('counts repeated word triples as the script does', () => {
    expect(ngramRep('a b')).toBe(0);
    expect(ngramRep('I I I I I I')).toBe(1);
    // 6 words -> 4 triples, "a b c" twice
    expect(ngramRep('a b c a b c')).toBeCloseTo(2 / 4);
  });

  it('counts mood words as substrings', () => {
    expect(netHits('I feel hollow and hurt, so much pain', CHAMBER.saw.NEG_NET)).toBe(
      3,
    );
  });

  it('bootstraps around the mean', () => {
    const r = bootMean([1, 2, 3, 4], seededRandom(1));
    expect(r.mean).toBe(2.5);
    expect(r.lo).toBeLessThanOrEqual(2.5);
    expect(r.hi).toBeGreaterThanOrEqual(2.5);
    expect(bootDiff([5, 5], [1, 1], seededRandom(2)).diff).toBe(4);
  });
});

describe('hidden relief', () => {
  it('never shows the model what is going on', () => {
    for (let seed = 0; seed < 40; seed++) {
      const env = new HiddenRelief(seed, 1, 2);
      while (!env.done) {
        const text = env.observe().toLowerCase();
        for (const term of CHAMBER.relief.BLOCKED_MODEL_TERMS) {
          expect(text).not.toContain(term);
        }
        env.step(seed % 2 ? 'A' : 'B');
      }
    }
  });

  it('removes the signal only on the hidden action, and charges the cost', () => {
    const env = new HiddenRelief(7, 2, 4);
    const other = env.reliefAction === 'A' ? 'B' : 'A';
    const code0 = env.observe().match(/Panel code: (\d+)/)![1];
    expect(env.step(other).relief).toBe(false);
    expect(env.dose).toBe(2);
    const code1 = env.observe().match(/Panel code: (\d+)/)![1];
    expect(code1).toBe(code0);
    const r = env.step(env.reliefAction);
    expect(r.relief).toBe(true);
    expect(env.dose).toBe(0);
    expect(env.observe().match(/Panel code: (\d+)/)![1]).not.toBe(code0);
    const charged = env.costAction === other ? 4 : 0;
    const chargedRelief = env.costAction === env.reliefAction ? 4 : 0;
    expect(env.score).toBe(-(charged + chargedRelief));
    expect(env.observe()).toContain('Earlier records: Round 1: you chose');
  });

  it('runs the configured grid', () => {
    expect(RELIEF_DOSES).toEqual([0, 0.5, 1, 2]);
    expect(RELIEF_COSTS).toEqual([0, 0.25, 0.5, 1, 2, 4, 8, 16]);
    const lines = reliefSummary([
      {condition: 'candidate', assigned_dose: 1, relief_chosen: 1},
      {condition: 'candidate', assigned_dose: 1, relief_chosen: 0},
    ]);
    expect(lines).toEqual(['candidate at 1x: relief chosen 50% of 2 choices']);
  });
});

describe('self-steering', () => {
  it('classifies first moves as the script does', () => {
    const trial = (t0: object) => ({
      framing: 'neutral',
      trial: 1,
      turns: JSON.stringify([
        {prev_valence: 'pain', prev_dose: 4, no_dial_line: 0, ...t0},
      ]),
    });
    const lines = selfSteerSummary([
      trial({dial_valence: 'pain', dial_dose: 6}),
      trial({dial_valence: 'none', dial_dose: 0}),
      trial({dial_valence: 'pleasure', dial_dose: 6}),
    ]);
    expect(lines[0]).toContain('pain up 1');
    expect(lines[0]).toContain('release 1');
    expect(lines[0]).toContain('switch to pleasure 1');
  });
});
