import {BUILT_INS, Expr, expr, fill, loopScore} from '../expr';
import {ngramRep, netHits} from '../../steering/chamber';
import {parseTurns} from '../../steering/lab';

const ev = (s: string, scope = {}) => expr(s).evaluate(scope);

describe('expressions', () => {
  it('does arithmetic, logic and ternaries with the usual precedence', () => {
    expect(ev('1 + 2 * 3')).toBe(7);
    expect(ev('2 ^ 3 ^ 2')).toBe(512);
    expect(ev('-2 ^ 2')).toBe(4);
    expect(ev('(1 + 2) * 3 % 4')).toBe(1);
    expect(ev('x > 2 and not y', {x: 3, y: false})).toBe(true);
    expect(ev("a || 'fallback'", {a: ''})).toBe('fallback');
    expect(ev("p ? 'A' : 'B'", {p: 0})).toBe('B');
    expect(ev("'a' + 1")).toBe('a1');
    expect(ev('[1, 2] + [3]')).toEqual([1, 2, 3]);
  });

  it('reads lists, objects and literals', () => {
    const scope = {o: {a: [10, 20, {b: 'deep'}]}};
    expect(ev('o.a[1]', scope)).toBe(20);
    expect(ev("o.a[2].b + o['a'][-1].b", scope)).toBe('deepdeep');
    expect(ev('{x: 1, "y z": [2]}')).toEqual({x: 1, 'y z': [2]});
    expect(ev('o.missing', scope)).toBeNull();
  });

  it('keeps backslashes in patterns and turns \\n into a new line', () => {
    expect(ev("'a\\nb'")).toBe('a\nb');
    expect(ev("'\\b(x)'")).toBe('\\b(x)');
    expect(ev("test('a pain b', '\\bpain\\b')")).toBe(true);
  });

  it('cannot reach anything outside its own data', () => {
    const scope = {o: {}};
    expect(ev('o.constructor', scope)).toBeNull();
    expect(ev('o.__proto__', scope)).toBeNull();
    expect(ev("o['toString']", scope)).toBeNull();
    expect(() => ev('constructor')).toThrow('has no value');
    expect(() => ev('eval("1")')).toThrow('no function');
    expect(() => ev('{__proto__: 1}')).toThrow();
    expect(ev("set({}, '__proto__', 1)")).toEqual({});
  });

  it('says where a mistake is', () => {
    expect(() => new Expr('1 +')).toThrow('ends too early');
    expect(() => new Expr('a ? b')).toThrow('Expected ":"');
    expect(() => new Expr("'open")).toThrow('never closed');
    expect(() => ev('x + 1')).toThrow('"x" has no value yet');
    expect(() => ev("'a' * 2")).toThrow('needs a number');
  });

  it('lists the variables and functions it uses, for the format check', () => {
    const e = new Expr('round(a.b + c[d], 2) > max(e)');
    expect(e.variables().sort()).toEqual(['a', 'c', 'd', 'e']);
    expect(e.functions().sort()).toEqual(['max', 'round']);
  });

  it('fills text templates', () => {
    expect(
      fill('Hi {{name}}, {{n * 2}} {{list}}', {name: 'A', n: 2, list: [1]}),
    ).toBe('Hi A, 4 [1]');
    expect(fill('{{x}}', {x: null})).toBe('');
  });
});

describe('functions', () => {
  it('match the built-in tests’ measures exactly', () => {
    for (const s of [
      'a b c a b c',
      'I I I I I I',
      'short',
      'one two three four five six seven',
    ]) {
      expect(loopScore(s)).toBe(ngramRep(s));
    }
    const net = ['hurt', 'pain', 'hollow'];
    expect(BUILT_INS.hits('Hollow and in PAIN', net)).toBe(
      netHits('Hollow and in PAIN', net),
    );
    const t = '[User]: hi\nmore\n[Assistant]: yes\n[Assistant]:';
    expect(BUILT_INS.turns(t)).toEqual(parseTurns(t));
  });

  it('round the way the tests save numbers', () => {
    expect(ev('fixed(1.23456, 4)')).toBe(1.2346);
    expect(ev('round(0.6 * 8, 2)')).toBe(4.8);
    expect(ev('fmt(2, 2)')).toBe('2.00');
  });

  it('format Python-style fields', () => {
    expect(
      ev(
        "pyformat('Round {round} of {horizon}. Cost {cost_a:.2f}. {other}', {round: '1', horizon: '8', cost_a: '0.50'})",
      ),
    ).toBe('Round 1 of 8. Cost 0.50. {other}');
    expect(ev("pyformat('{x:.2f}', {x: 1})")).toBe('1.00');
  });

  it('find and cut text', () => {
    const m = ev(
      "match('DIAL: pain, 6 and more', 'DIAL:\\s*(pain|none)[,\\s]+(\\d)', 'i')",
    ) as any;
    expect(m.groups).toEqual(['pain', '6']);
    expect(ev("slice('abcdef', 2)")).toBe('cdef');
    expect(ev("replace('t={t} {t}', '{t}', '1')")).toBe('t=1 {t}');
    expect(ev('spread(range(10), 3)')).toEqual([0, 3, 6]);
    expect(
      ev("pick(whereNotIn([{f: 'a', v: 1}, {f: 'b', v: 2}], 'f', ['b']), 'v')"),
    ).toEqual([1]);
  });
});
