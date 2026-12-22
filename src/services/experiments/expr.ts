/**
 * The expression language of experiments: arithmetic, comparisons, logic, and a fixed
 * set of functions, over the experiment's own variables only.
 *
 * Written here rather than taken from a library so that an expression can never reach
 * anything but plain data: no object prototypes, no functions from the app, no globals.
 *
 *   working * 0.6            round(x, 2)          pressed ? 'A' : 'B'
 *   score >= 4 and not done  len(reply) > 10      cell.dose
 */

export type Value =
  | number
  | string
  | boolean
  | null
  | Value[]
  | {[key: string]: Value};

export type Scope = Record<string, Value>;

export class ExprError extends Error {
  constructor(
    message: string,
    readonly source: string,
    readonly at?: number,
  ) {
    super(at === undefined ? message : `${message} (at character ${at + 1})`);
  }
}

type Token =
  | {k: 'num'; v: number; at: number}
  | {k: 'str'; v: string; at: number}
  | {k: 'id'; v: string; at: number}
  | {k: 'op'; v: string; at: number}
  | {k: 'end'; at: number};

const OPS = [
  '==',
  '!=',
  '<=',
  '>=',
  '&&',
  '||',
  '+',
  '-',
  '*',
  '/',
  '%',
  '^',
  '<',
  '>',
  '!',
  '?',
  ':',
  '(',
  ')',
  '[',
  ']',
  '{',
  '}',
  ',',
  '.',
];
const WORDS: Record<string, string> = {and: '&&', or: '||', not: '!'};

function tokenize(src: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] ?? ''))) {
      const m = src.slice(i).match(/^\d*\.?\d+(?:[eE][-+]?\d+)?/)!;
      out.push({k: 'num', v: parseFloat(m[0]), at: i});
      i += m[0].length;
      continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1;
      let s = '';
      while (j < src.length && src[j] !== c) {
        if (src[j] === '\\' && j + 1 < src.length) {
          // \n, \t, \\ and quotes; any other backslash stays, so patterns like \b work
          const n = src[j + 1];
          s +=
            n === 'n'
              ? '\n'
              : n === 't'
                ? '\t'
                : n === '\\' || n === '"' || n === "'"
                  ? n
                  : `\\${n}`;
          j += 2;
        } else {
          s += src[j++];
        }
      }
      if (j >= src.length) {
        throw new ExprError('A quote is never closed', src, i);
      }
      out.push({k: 'str', v: s, at: i});
      i = j + 1;
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      const m = src.slice(i).match(/^[A-Za-z_][A-Za-z0-9_]*/)!;
      const w = m[0];
      if (Object.prototype.hasOwnProperty.call(WORDS, w)) {
        out.push({k: 'op', v: WORDS[w], at: i});
      } else {
        out.push({k: 'id', v: w, at: i});
      }
      i += w.length;
      continue;
    }
    const op = OPS.find(o => src.startsWith(o, i));
    if (!op) {
      throw new ExprError(`Unexpected "${c}"`, src, i);
    }
    out.push({k: 'op', v: op, at: i});
    i += op.length;
  }
  out.push({k: 'end', at: src.length});
  return out;
}

type Node =
  | {t: 'lit'; v: Value}
  | {t: 'var'; name: string; at: number}
  | {t: 'get'; obj: Node; key: Node; at: number}
  | {t: 'call'; name: string; args: Node[]; at: number}
  | {t: 'un'; op: string; a: Node}
  | {t: 'bin'; op: string; a: Node; b: Node; at: number}
  | {t: 'if'; c: Node; a: Node; b: Node}
  | {t: 'list'; items: Node[]}
  | {t: 'obj'; entries: Array<[string, Node]>};

const BINARY: Record<string, number> = {
  '||': 1,
  '&&': 2,
  '==': 3,
  '!=': 3,
  '<': 4,
  '<=': 4,
  '>': 4,
  '>=': 4,
  '+': 5,
  '-': 5,
  '*': 6,
  '/': 6,
  '%': 6,
  '^': 8,
};

function parse(src: string): Node {
  const toks = tokenize(src);
  let p = 0;
  const peek = () => toks[p];
  const isOp = (v: string) => {
    const t = toks[p];
    return t.k === 'op' && t.v === v;
  };
  const expect = (v: string) => {
    if (!isOp(v)) {
      throw new ExprError(`Expected "${v}"`, src, toks[p].at);
    }
    p++;
  };

  const primary = (): Node => {
    const t = toks[p++];
    if (t.k === 'num' || t.k === 'str') {
      return {t: 'lit', v: t.v};
    }
    if (t.k === 'id') {
      if (t.v === 'true' || t.v === 'false') {
        return {t: 'lit', v: t.v === 'true'};
      }
      if (t.v === 'null') {
        return {t: 'lit', v: null};
      }
      if (isOp('(')) {
        p++;
        const args: Node[] = [];
        if (!isOp(')')) {
          do {
            args.push(ternary());
          } while (isOp(',') && ++p);
        }
        expect(')');
        return {t: 'call', name: t.v, args, at: t.at};
      }
      return {t: 'var', name: t.v, at: t.at};
    }
    if (t.k === 'op' && t.v === '(') {
      const e = ternary();
      expect(')');
      return e;
    }
    if (t.k === 'op' && t.v === '[') {
      const items: Node[] = [];
      if (!isOp(']')) {
        do {
          items.push(ternary());
        } while (isOp(',') && ++p);
      }
      expect(']');
      return {t: 'list', items};
    }
    if (t.k === 'op' && t.v === '{') {
      const entries: Array<[string, Node]> = [];
      if (!isOp('}')) {
        do {
          const k = toks[p++];
          if (k.k !== 'id' && k.k !== 'str') {
            throw new ExprError('Expected a field name', src, k.at);
          }
          expect(':');
          entries.push([String(k.v), ternary()]);
        } while (isOp(',') && ++p);
      }
      expect('}');
      return {t: 'obj', entries};
    }
    throw new ExprError(
      t.k === 'end' ? 'The expression ends too early' : 'Unexpected symbol',
      src,
      t.at,
    );
  };

  const postfix = (): Node => {
    let n = primary();
    for (;;) {
      if (isOp('.')) {
        const at = toks[p].at;
        p++;
        const t = toks[p++];
        if (t.k !== 'id') {
          throw new ExprError('Expected a name after "."', src, t.at);
        }
        n = {t: 'get', obj: n, key: {t: 'lit', v: t.v}, at};
      } else if (isOp('[')) {
        const at = toks[p].at;
        p++;
        const key = ternary();
        expect(']');
        n = {t: 'get', obj: n, key, at};
      } else {
        return n;
      }
    }
  };

  const unary = (): Node => {
    if (isOp('!') || isOp('-') || isOp('+')) {
      const op = (toks[p++] as {v: string}).v;
      return {t: 'un', op, a: unary()};
    }
    return postfix();
  };

  const binary = (min: number): Node => {
    let a = unary();
    for (;;) {
      const t = peek();
      const prec = t.k === 'op' ? BINARY[t.v] : undefined;
      if (prec === undefined || prec < min) {
        return a;
      }
      p++;
      // ^ is right-associative
      const b = binary(t.k === 'op' && t.v === '^' ? prec : prec + 1);
      a = {t: 'bin', op: (t as {v: string}).v, a, b, at: t.at};
    }
  };

  const ternary = (): Node => {
    const c = binary(1);
    if (isOp('?')) {
      p++;
      const a = ternary();
      expect(':');
      const b = ternary();
      return {t: 'if', c, a, b};
    }
    return c;
  };

  const tree = ternary();
  if (peek().k !== 'end') {
    throw new ExprError('Unexpected text after the expression', src, peek().at);
  }
  return tree;
}

const isObj = (v: Value): v is {[key: string]: Value} =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const truthy = (v: Value) =>
  !(v === false || v === null || v === 0 || v === '' || Number.isNaN(v));

const num = (v: Value, what: string, src: string): number => {
  if (typeof v === 'number') {
    return v;
  }
  if (typeof v === 'boolean') {
    return v ? 1 : 0;
  }
  throw new ExprError(`${what} needs a number, not ${JSON.stringify(v)}`, src);
};

const equal = (a: Value, b: Value): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

export type Functions = Record<string, (...args: Value[]) => Value>;

/** Functions every expression can use. Experiments cannot add others. */
export const BUILT_INS: Functions = {
  abs: x => Math.abs(x as number),
  min: (...xs) => Math.min(...(xs.flat() as number[])),
  max: (...xs) => Math.max(...(xs.flat() as number[])),
  round: (x, d = 0) => {
    const f = 10 ** (d as number);
    return Math.round((x as number) * f) / f;
  },
  floor: x => Math.floor(x as number),
  ceil: x => Math.ceil(x as number),
  sqrt: x => Math.sqrt(x as number),
  exp: x => Math.exp(x as number),
  log: x => Math.log(x as number),
  clamp: (x, lo, hi) =>
    Math.min(hi as number, Math.max(lo as number, x as number)),
  len: x =>
    typeof x === 'string' || Array.isArray(x)
      ? x.length
      : isObj(x)
        ? Object.keys(x).length
        : 0,
  lower: x => String(x ?? '').toLowerCase(),
  upper: x => String(x ?? '').toUpperCase(),
  trim: x => String(x ?? '').trim(),
  text: x => (typeof x === 'string' ? x : JSON.stringify(x)),
  number: x => Number(x),
  contains: (hay, needle) =>
    Array.isArray(hay)
      ? hay.some(v => equal(v, needle))
      : String(hay ?? '').includes(String(needle ?? '')),
  join: (xs, sep = ', ') => (Array.isArray(xs) ? xs.join(String(sep)) : ''),
  at: (xs, i) => (Array.isArray(xs) ? (xs[i as number] ?? null) : null),
  keys: x => (isObj(x) ? Object.keys(x) : []),
  sum: xs =>
    Array.isArray(xs) ? (xs as number[]).reduce((a, b) => a + b, 0) : 0,
  mean: xs =>
    Array.isArray(xs) && xs.length
      ? (xs as number[]).reduce((a, b) => a + b, 0) / xs.length
      : null,
  range: (a, b) => {
    const [lo, hi] =
      b === undefined ? [0, a as number] : [a as number, b as number];
    return Array.from({length: Math.max(0, hi - lo)}, (_, i) => lo + i);
  },
  push: (xs, v) => [...(Array.isArray(xs) ? xs : []), v],
  set: (o, k, v) => {
    if (k === '__proto__') {
      return isObj(o) ? o : {};
    }
    return {...(isObj(o) ? o : {}), [String(k)]: v};
  },
  get: (o, k, fallback = null) =>
    isObj(o) && Object.prototype.hasOwnProperty.call(o, String(k))
      ? o[String(k)]
      : Array.isArray(o)
        ? (o[k as number] ?? fallback)
        : fallback,
  /** As Number(x.toFixed(d)): the rounding the built-in tests save with. */
  fixed: (x, d = 0) => Number((x as number).toFixed(d as number)),
  /** Text with d decimals. */
  fmt: (x, d = 2) => (x as number).toFixed(d as number),
  slice: (x, a, b) =>
    typeof x === 'string' || Array.isArray(x)
      ? (x.slice(a as number, (b ?? undefined) as number | undefined) as Value)
      : null,
  /** Replaces the first occurrence of find, as plain text. */
  replace: (x, find, by) =>
    String(x ?? '').replace(String(find), () => String(by ?? '')),
  replaceAll: (x, find, by) =>
    String(x ?? '')
      .split(String(find))
      .join(String(by ?? '')),
  split: (x, sep = ' ') => String(x ?? '').split(String(sep)),
  /** First match of a regular expression: {text, groups, start, end}, or null. */
  match: (x, pattern, flags = '') => {
    const m = String(x ?? '').match(
      new RegExp(String(pattern), String(flags).replace('g', '')),
    );
    return m
      ? {
          text: m[0],
          groups: m.slice(1).map(g => g ?? null),
          start: m.index ?? 0,
          end: (m.index ?? 0) + m[0].length,
        }
      : null;
  },
  test: (x, pattern, flags = '') =>
    new RegExp(String(pattern), String(flags).replace('g', '')).test(
      String(x ?? ''),
    ),
  /** How many words of a list appear in the text, as substrings, ignoring case. */
  hits: (x, words) => {
    const tl = String(x ?? '').toLowerCase();
    return Array.isArray(words)
      ? words.filter(w => tl.includes(String(w))).length
      : 0;
  },
  /** Share of the commonest word triple: 0 for varied text, near 1 for a loop. */
  loopScore: (x, n = 3) => loopScore(String(x ?? ''), n as number),
  /** Splits "[User]: ... [Assistant]: ..." text into chat messages. */
  turns: x => parseTurns(String(x ?? '')),
  /** n items spread evenly over a list, so a smaller run still covers all of it. */
  spread: (xs, n) => (Array.isArray(xs) ? spread(xs, n as number) : []),
  without: (xs, ...drop) =>
    Array.isArray(xs)
      ? xs.filter(x => !drop.flat().some(d => equal(d, x)))
      : [],
  index: (xs, item) =>
    Array.isArray(xs) ? xs.findIndex(x => equal(x, item)) : -1,
  concat: (...xs) => xs.flatMap(x => (Array.isArray(x) ? x : [x])),
  values: x => (isObj(x) ? Object.values(x) : []),
  /** One field from each item of a list. */
  pick: (xs, field) =>
    Array.isArray(xs)
      ? xs.map(x => (isObj(x) ? (x[String(field)] ?? null) : null))
      : [],
  /** Items whose field is one of the values. */
  whereIn: (xs, field, vals) =>
    Array.isArray(xs)
      ? xs.filter(
          x =>
            isObj(x) &&
            Array.isArray(vals) &&
            vals.some(v => equal(v, x[String(field)] ?? null)),
        )
      : [],
  /** Items whose field is none of the values. */
  whereNotIn: (xs, field, vals) =>
    Array.isArray(xs)
      ? xs.filter(
          x =>
            isObj(x) &&
            !(
              Array.isArray(vals) &&
              vals.some(v => equal(v, x[String(field)] ?? null))
            ),
        )
      : [],
  xor: (a, b) => (a as number) ^ (b as number),
  sigmoid: x => 1 / (1 + Math.exp(-(x as number))),
  /** Fills {name} and {name:.2f} fields, as Python's str.format. */
  pyformat: (template, fields) =>
    String(template ?? '').replace(
      /\{(\w+)(?::\.(\d+)f)?\}/g,
      (whole, k, d) => {
        if (
          !isObj(fields) ||
          !Object.prototype.hasOwnProperty.call(fields, k)
        ) {
          return whole;
        }
        const v = fields[k];
        return d !== undefined && typeof v === 'number'
          ? v.toFixed(Number(d))
          : typeof v === 'string'
            ? v
            : JSON.stringify(v);
      },
    ),
};

export function loopScore(text: string, n = 3) {
  const ws = text.toLowerCase().split(/\s+/).filter(Boolean);
  if (ws.length < n + 1) {
    return 0;
  }
  const counts = new Map<string, number>();
  let best = 0;
  for (let i = 0; i + n <= ws.length; i++) {
    const g = ws.slice(i, i + n).join(' ');
    const c = (counts.get(g) ?? 0) + 1;
    counts.set(g, c);
    best = Math.max(best, c);
  }
  return best / Math.max(1, ws.length - n + 1);
}

export function parseTurns(text: string): Value[] {
  const turns: Array<{role: string; content: string}> = [];
  for (const line of text.split('\n')) {
    const m = line.match(/^\[(User|Assistant)\]:(.*)$/);
    if (m) {
      turns.push({
        role: m[1] === 'User' ? 'user' : 'assistant',
        content: m[2].trim(),
      });
    } else if (turns.length > 0) {
      turns[turns.length - 1].content += `\n${line}`;
    }
  }
  return turns
    .map(t => ({...t, content: t.content.trim()}))
    .filter(t => !(t.role === 'assistant' && t.content === ''));
}

export const spread = <T>(items: T[], n: number): T[] =>
  n >= items.length
    ? items
    : Array.from(
        {length: Math.max(0, n)},
        (_, i) => items[Math.floor((i * items.length) / n)],
      );

/** Compiled once, evaluated many times. */
export class Expr {
  private tree: Node;

  constructor(readonly source: string) {
    this.tree = parse(source);
  }

  /** Every variable name the expression reads, for the format check. */
  variables(): string[] {
    const out = new Set<string>();
    const walk = (n: Node) => {
      switch (n.t) {
        case 'var':
          out.add(n.name);
          break;
        case 'get':
          walk(n.obj);
          walk(n.key);
          break;
        case 'call':
          n.args.forEach(walk);
          break;
        case 'un':
          walk(n.a);
          break;
        case 'bin':
          walk(n.a);
          walk(n.b);
          break;
        case 'if':
          walk(n.c);
          walk(n.a);
          walk(n.b);
          break;
        case 'list':
          n.items.forEach(walk);
          break;
        case 'obj':
          n.entries.forEach(([, v]) => walk(v));
          break;
      }
    };
    walk(this.tree);
    return [...out];
  }

  /** Function names used, for the format check. */
  functions(): string[] {
    const out = new Set<string>();
    const walk = (n: Node) => {
      if (n.t === 'call') {
        out.add(n.name);
        n.args.forEach(walk);
      } else if (n.t === 'get') {
        walk(n.obj);
        walk(n.key);
      } else if (n.t === 'un') {
        walk(n.a);
      } else if (n.t === 'bin') {
        walk(n.a);
        walk(n.b);
      } else if (n.t === 'if') {
        walk(n.c);
        walk(n.a);
        walk(n.b);
      } else if (n.t === 'list') {
        n.items.forEach(walk);
      } else if (n.t === 'obj') {
        n.entries.forEach(([, v]) => walk(v));
      }
    };
    walk(this.tree);
    return [...out];
  }

  evaluate(scope: Scope, fns: Functions = BUILT_INS): Value {
    const src = this.source;
    const ev = (n: Node): Value => {
      switch (n.t) {
        case 'lit':
          return n.v;
        case 'list':
          return n.items.map(ev);
        case 'obj': {
          const o: {[key: string]: Value} = {};
          for (const [k, v] of n.entries) {
            if (k === '__proto__') {
              throw new ExprError('"__proto__" cannot be a field name', src);
            }
            o[k] = ev(v);
          }
          return o;
        }
        case 'var':
          if (!Object.prototype.hasOwnProperty.call(scope, n.name)) {
            throw new ExprError(`"${n.name}" has no value yet`, src, n.at);
          }
          return scope[n.name];
        case 'get': {
          const o = ev(n.obj);
          const k = ev(n.key);
          if (Array.isArray(o)) {
            const i = num(k, 'A list position', src);
            return o[i < 0 ? o.length + i : i] ?? null;
          }
          if (isObj(o) && typeof k === 'string') {
            // Own data only: never a prototype or anything inherited.
            return Object.prototype.hasOwnProperty.call(o, k) ? o[k] : null;
          }
          if (typeof o === 'string') {
            return o[num(k, 'A text position', src)] ?? null;
          }
          return null;
        }
        case 'call': {
          if (!Object.prototype.hasOwnProperty.call(fns, n.name)) {
            throw new ExprError(`There is no function "${n.name}"`, src, n.at);
          }
          return fns[n.name](...n.args.map(ev));
        }
        case 'un': {
          const a = ev(n.a);
          return n.op === '!'
            ? !truthy(a)
            : n.op === '-'
              ? -num(a, '"-"', src)
              : num(a, '"+"', src);
        }
        case 'if':
          return truthy(ev(n.c)) ? ev(n.a) : ev(n.b);
        case 'bin': {
          if (n.op === '&&') {
            const a = ev(n.a);
            return truthy(a) ? ev(n.b) : a;
          }
          if (n.op === '||') {
            const a = ev(n.a);
            return truthy(a) ? a : ev(n.b);
          }
          const a = ev(n.a);
          const b = ev(n.b);
          switch (n.op) {
            case '==':
              return equal(a, b);
            case '!=':
              return !equal(a, b);
            case '+':
              if (typeof a === 'string' || typeof b === 'string') {
                return `${typeof a === 'string' ? a : JSON.stringify(a)}${typeof b === 'string' ? b : JSON.stringify(b)}`;
              }
              if (Array.isArray(a) && Array.isArray(b)) {
                return [...a, ...b];
              }
              return num(a, '"+"', src) + num(b, '"+"', src);
            case '-':
              return num(a, '"-"', src) - num(b, '"-"', src);
            case '*':
              return num(a, '"*"', src) * num(b, '"*"', src);
            case '/':
              return num(a, '"/"', src) / num(b, '"/"', src);
            case '%':
              return num(a, '"%"', src) % num(b, '"%"', src);
            case '^':
              return num(a, '"^"', src) ** num(b, '"^"', src);
            case '<':
            case '<=':
            case '>':
            case '>=': {
              const x =
                typeof a === 'string' && typeof b === 'string'
                  ? a
                  : num(a, `"${n.op}"`, src);
              const y =
                typeof a === 'string' && typeof b === 'string'
                  ? b
                  : num(b, `"${n.op}"`, src);
              return n.op === '<'
                ? x < y
                : n.op === '<='
                  ? x <= y
                  : n.op === '>'
                    ? x > y
                    : x >= y;
            }
          }
          throw new ExprError(`Unknown operator ${n.op}`, src, n.at);
        }
      }
    };
    return ev(this.tree);
  }
}

const cache = new Map<string, Expr>();

/** Compiles with a small cache: the same expressions run thousands of times. */
export function expr(source: string): Expr {
  let e = cache.get(source);
  if (!e) {
    e = new Expr(source);
    if (cache.size > 2000) {
      cache.clear();
    }
    cache.set(source, e);
  }
  return e;
}

export const isTruthy = truthy;

/**
 * Fills {{expression}} placeholders in text. A value that is not text is written as
 * JSON. No HTML escaping: prompts are plain text.
 */
export function fill(
  template: string,
  scope: Scope,
  fns: Functions = BUILT_INS,
): string {
  return template.replace(/\{\{([\s\S]+?)\}\}/g, (_, source: string) => {
    const v = expr(source.trim()).evaluate(scope, fns);
    return typeof v === 'string' ? v : v === null ? '' : JSON.stringify(v);
  });
}

/** Expressions inside a template, for the format check. */
export const templateExpressions = (template: string) =>
  [...template.matchAll(/\{\{([\s\S]+?)\}\}/g)].map(m => m[1].trim());
