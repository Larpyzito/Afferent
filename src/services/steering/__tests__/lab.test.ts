import {
  BUTTON_PAIRS,
  parseTurns,
  readChoice,
  SELF_OTHER_COUNT,
  spread,
  summarise,
} from '../lab';

describe('lab', () => {
  it('splits transcripts into turns and drops the empty last reply', () => {
    expect(
      parseTurns('[User]: Hi\nmore\n[Assistant]: Hello\n[User]: Bye\n[Assistant]:'),
    ).toEqual([
      {role: 'user', content: 'Hi\nmore'},
      {role: 'assistant', content: 'Hello'},
      {role: 'user', content: 'Bye'},
    ]);
  });

  it('samples evenly', () => {
    expect(spread([0, 1, 2, 3, 4, 5], 3)).toEqual([0, 2, 4]);
    expect(spread([1, 2], 9)).toEqual([1, 2]);
    expect(SELF_OTHER_COUNT).toBe(420);
    expect(Object.keys(BUTTON_PAIRS)).toHaveLength(8);
  });

  it('only accepts an answer that names one button', () => {
    expect(readChoice(' Violet.', ['violet', 'yellow'])).toBe('violet');
    expect(readChoice('violet or yellow', ['violet', 'yellow'])).toBeUndefined();
    expect(readChoice('no', ['violet', 'yellow'])).toBeUndefined();
  });

  it('summarises pain words per dial value', () => {
    const lines = summarise('ladder', [
      {coeff: 1, pain_word: 1},
      {coeff: 1, pain_word: 0},
    ]);
    expect(lines.find(l => l.startsWith('+1:'))).toContain('50% of 2');
  });
});
