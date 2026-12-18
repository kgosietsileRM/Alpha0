import { clamp, mix } from './math';
type NumericFn = (...args: number[]) => number;
type Context = Record<string, number | NumericFn>;
type Expression = (ctx: Context) => number;
/* Numeric expression grammar. No eval, Function, browser API access or loops. */
const exprCache = new Map<string, Expression>();
export function compileExpr(src: string): Expression {
  if (exprCache.has(src)) return exprCache.get(src)!;
  if (src.length > 640) throw Error('Expression too long');
  let a = src.match(/(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?|\w+|[^\s]/gi) || [],
    i = 0;
  const need = (v: string) => {
    if (a[i++] !== v) throw Error('Expected ' + v);
  };
  const fn: Record<string, NumericFn> = {
    sin: Math.sin,
    cos: Math.cos,
    tan: Math.tan,
    abs: Math.abs,
    round: Math.round,
    min: Math.min,
    max: Math.max,
    sqrt: Math.sqrt,
    pow: Math.pow,
    floor: Math.floor,
    ceil: Math.ceil,
    fract: (x) => x - Math.floor(x),
    radians: (x) => (x * Math.PI) / 180,
    degrees: (x) => (x * 180) / Math.PI,
    quantize: (x, step = 1) => Math.round(x / step) * step,
    remap: (v, lo, hi, a, b) => mix(a, b, (v - lo) / (hi - lo)),
    smoothstep: (a, b, v) => {
      const t = clamp((v - a) / (b - a), 0, 1);
      return t * t * (3 - 2 * t);
    },
    clamp,
    mix,
  };
  function read(level = 1): Expression {
    let x = a[i++],
      r: Expression;
    if (x === '(') {
      r = read();
      need(')');
    } else if (x === '-' || x === '+') {
      let g = read(5);
      r = (ctx) => (x === '-' ? -g(ctx) : g(ctx));
    } else if (x !== undefined && isFinite(+x)) r = () => +x;
    else if (a[i] === '(') {
      i++;
      let ar: Expression[] = [];
      if (a[i] !== ')') {
        ar.push(read());
        while (a[i] === ',') {
          i++;
          ar.push(read());
        }
      }
      need(')');
      if (
        !Object.hasOwn(fn, x) &&
        !['wiggle', 'loop', 'pingpong', 'random', 'audio', 'link', 'spring', 'delay', 'control'].includes(x)
      )
        throw Error('Unknown function: ' + x);
      r = (ctx) => (Object.hasOwn(fn, x) ? fn[x] : (ctx[x] as NumericFn))(...ar.map((g) => g(ctx)));
    } else if (['time', 'frame', 'value', 'pi', 'fps', 'index'].includes(x)) r = (ctx) => ctx[x] as number;
    else throw Error('Unexpected ' + (x || 'end of expression'));
    for (;;) {
      let op = a[i],
        p = { '+': 1, '-': 1, '*': 2, '/': 2, '%': 2, '^': 3 }[op];
      if (p === undefined || !Number.isInteger(p) || p < level) break;
      i++;
      let g = read(p + 1),
        u: Expression = r;
      r = (c) => {
        let m = u(c),
          n = g(c);
        return op === '+'
          ? m + n
          : op === '-'
            ? m - n
            : op === '*'
              ? m * n
              : op === '/'
                ? m / n
                : op === '%'
                  ? m % n
                  : m ** n;
      };
    }
    return r;
  }
  let result = read();
  if (i < a.length) throw Error('Unexpected ' + a[i]);
  if (exprCache.size >= 512) exprCache.clear();
  exprCache.set(src, result);
  return result;
}
