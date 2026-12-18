import type { GraphPlugin } from './plugins';

export const mathOperations = [
  'add',
  'subtract',
  'multiply',
  'divide',
  'modulo',
  'negate',
  'absolute',
  'min',
  'max',
  'clamp',
  'round',
  'floor',
  'ceil',
  'power',
  'sqrt',
  'lerp',
  'sin',
  'cos',
  'tan',
] as const;
export const unaryMath = [
  'negate',
  'absolute',
  'round',
  'floor',
  'ceil',
  'sqrt',
  'sin',
  'cos',
  'tan',
] as const;
export const compareOperations = [
  'less',
  'greater',
  'equal',
  'notEqual',
  'greaterEqual',
  'lessEqual',
] as const;
export const logicOperations = ['and', 'or', 'not', 'xor'] as const;
export type DataNode =
  | { id: string; kind: 'number'; value: number }
  | { id: string; kind: 'boolean'; value: boolean }
  | { id: string; kind: 'string'; value: string }
  | { id: string; kind: 'getVariable'; variable: string; valueType: 'number' | 'boolean' | 'string' }
  | { id: string; kind: 'math'; op: (typeof mathOperations)[number] }
  | { id: string; kind: 'compare'; op: (typeof compareOperations)[number] }
  | { id: string; kind: 'logic'; op: (typeof logicOperations)[number] };
export type DataLink = {
  from: string;
  to: string;
  input: 'a' | 'b' | 'c' | 'condition' | 'visible' | 'value' | 'text';
};
export type Value = number | boolean | string;
type ValueType = 'number' | 'boolean' | 'string';
const idOk = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(value);
const keys = (v: object, list: string[]) => Object.keys(v).every((k) => list.includes(k));
export function dataOutputType(p: GraphPlugin, id: string): ValueType | undefined {
  const widget = p.nodes.find((n) => n.id === id);
  if (widget?.kind === 'toggle') return 'boolean';
  if (widget?.kind === 'slider' || widget?.kind === 'numberField') return 'number';
  const node = p.dataNodes?.find((n) => n.id === id);
  return node
    ? node.kind === 'getVariable'
      ? node.valueType
      : node.kind === 'string'
        ? 'string'
        : node.kind === 'number' || node.kind === 'math'
          ? 'number'
          : 'boolean'
    : undefined;
}
export function dataInputType(p: GraphPlugin, id: string, input: string): ValueType | undefined {
  if (input === 'value') {
    const action = p.actions.find((n) => n.id === id && n.kind === 'setVariable');
    return action?.kind === 'setVariable' ? action.valueType : undefined;
  }
  if (input === 'text' && p.nodes.some((n) => n.id === id)) return 'string';
  if (input === 'visible' && p.nodes.some((n) => n.id === id)) return 'boolean';
  if (input === 'condition' && p.actions.some((n) => n.id === id && n.kind === 'branch')) return 'boolean';
  const node = p.dataNodes?.find((n) => n.id === id);
  if (!node || !['a', 'b', 'c'].includes(input)) return;
  if (node.kind === 'math') {
    if (input === 'b' && (unaryMath as readonly string[]).includes(node.op)) return;
    if (input === 'c' && node.op !== 'clamp' && node.op !== 'lerp') return;
    return 'number';
  }
  if (node.kind === 'compare' && input !== 'c') return 'number';
  if (node.kind === 'logic' && input !== 'c' && (node.op !== 'not' || input === 'a')) return 'boolean';
}
export function validateDataGraph(p: GraphPlugin) {
  const nodes = p.dataNodes ?? [],
    links = p.dataLinks ?? [];
  if (!Array.isArray(nodes) || nodes.length > 32 || !Array.isArray(links) || links.length > 96)
    throw Error('Invalid data graph');
  const ids = new Set([...p.nodes.map((n) => n.id), ...p.actions.map((n) => n.id)]);
  for (const node of nodes) {
    if (!node || typeof node !== 'object' || Array.isArray(node) || !idOk(node.id) || ids.has(node.id))
      throw Error('Invalid data node');
    if (node.kind === 'number') {
      if (
        !keys(node, ['id', 'kind', 'value']) ||
        typeof node.value !== 'number' ||
        !Number.isFinite(node.value) ||
        Math.abs(node.value) > 1e6
      )
        throw Error('Invalid number node');
    } else if (node.kind === 'boolean') {
      if (!keys(node, ['id', 'kind', 'value']) || typeof node.value !== 'boolean')
        throw Error('Invalid boolean node');
    } else if (node.kind === 'string') {
      if (!keys(node, ['id', 'kind', 'value']) || typeof node.value !== 'string' || node.value.length > 400)
        throw Error('Invalid text node');
    } else if (node.kind === 'getVariable') {
      if (
        !keys(node, ['id', 'kind', 'variable', 'valueType']) ||
        !idOk(node.variable) ||
        !['number', 'boolean', 'string'].includes(node.valueType)
      )
        throw Error('Invalid variable getter');
    } else if (node.kind === 'math') {
      if (!keys(node, ['id', 'kind', 'op']) || !(mathOperations as readonly string[]).includes(node.op))
        throw Error('Invalid math node');
    } else if (node.kind === 'compare') {
      if (!keys(node, ['id', 'kind', 'op']) || !(compareOperations as readonly string[]).includes(node.op))
        throw Error('Invalid comparison node');
    } else if (node.kind === 'logic') {
      if (!keys(node, ['id', 'kind', 'op']) || !(logicOperations as readonly string[]).includes(node.op))
        throw Error('Invalid logic node');
    } else throw Error('Unsupported data node');
    ids.add(node.id);
  }
  const inputs = new Set<string>();
  for (const link of links) {
    if (
      !link ||
      typeof link !== 'object' ||
      Array.isArray(link) ||
      !keys(link, ['from', 'to', 'input']) ||
      !idOk(link.from) ||
      !idOk(link.to) ||
      typeof link.input !== 'string'
    )
      throw Error('Invalid data link');
    const output = dataOutputType(p, link.from),
      input = dataInputType(p, link.to, link.input);
    if (!output || !input || output !== input) throw Error('Incompatible data sockets');
    const key = link.to + ':' + link.input;
    if (inputs.has(key)) throw Error('Data input already connected');
    inputs.add(key);
  }
  const visited = new Set<string>(),
    active = new Set<string>();
  function visit(id: string) {
    if (active.has(id)) throw Error('Data graph cannot contain a cycle');
    if (visited.has(id)) return;
    active.add(id);
    for (const link of links) if (link.to === id && nodes.some((n) => n.id === link.from)) visit(link.from);
    active.delete(id);
    visited.add(id);
  }
  nodes.forEach((n) => visit(n.id));
}
/** Pull data on demand. A single evaluation caches pure results for that read. */
export function dataReader(
  p: GraphPlugin,
  toggles: Record<string, boolean> = {},
  numbers: Record<string, number> = {},
  variables: Record<string, Value> = {},
  defaults: Record<string, Value> = {}
) {
  const cache = new Map<string, Value>(),
    visiting = new Set<string>();
  function input(id: string, port: string, fallback: Value): Value {
    const link = p.dataLinks?.find((l) => l.to === id && l.input === port);
    return link ? read(link.from) : fallback;
  }
  function read(id: string): Value {
    if (cache.has(id)) return cache.get(id)!;
    if (visiting.has(id)) return false;
    visiting.add(id);
    let value: Value = false;
    const widget = p.nodes.find((n) => n.id === id);
    const node = p.dataNodes?.find((n) => n.id === id);
    if (widget?.kind === 'toggle') value = toggles[id] ?? widget.initial === true;
    else if (widget?.kind === 'slider' || widget?.kind === 'numberField')
      value = numbers[id] ?? (typeof widget.initial === 'number' ? widget.initial : 0);
    else if (node?.kind === 'number' || node?.kind === 'boolean' || node?.kind === 'string')
      value = node.value;
    else if (node?.kind === 'getVariable') {
      const v = variables[node.variable] ?? defaults[node.variable];
      value =
        typeof v === node.valueType
          ? v
          : node.valueType === 'boolean'
            ? false
            : node.valueType === 'string'
              ? ''
              : 0;
    } else if (node?.kind === 'math') {
      const a = Number(input(id, 'a', 0)),
        b = Number(input(id, 'b', 0));
      const c = Number(input(id, 'c', 0));
      switch (node.op) {
        case 'add':
          value = a + b;
          break;
        case 'subtract':
          value = a - b;
          break;
        case 'multiply':
          value = a * b;
          break;
        case 'divide':
          value = b === 0 ? 0 : a / b;
          break;
        case 'modulo':
          value = b === 0 ? 0 : a % b;
          break;
        case 'negate':
          value = -a;
          break;
        case 'absolute':
          value = Math.abs(a);
          break;
        case 'min':
          value = Math.min(a, b);
          break;
        case 'max':
          value = Math.max(a, b);
          break;
        case 'clamp':
          value = Math.max(Math.min(b, c), Math.min(Math.max(b, c), a));
          break;
        case 'round':
          value = Math.round(a);
          break;
        case 'floor':
          value = Math.floor(a);
          break;
        case 'ceil':
          value = Math.ceil(a);
          break;
        case 'power':
          value = Math.pow(a, b);
          break;
        case 'sqrt':
          value = Math.sqrt(a);
          break;
        case 'lerp':
          value = a + (b - a) * c;
          break;
        case 'sin':
          value = Math.sin(a);
          break;
        case 'cos':
          value = Math.cos(a);
          break;
        case 'tan':
          value = Math.tan(a);
          break;
      }
      value = Math.max(-1e9, Math.min(1e9, Number.isFinite(value) ? value : 0));
    } else if (node?.kind === 'compare') {
      const a = Number(input(id, 'a', 0)),
        b = Number(input(id, 'b', 0));
      value =
        node.op === 'less'
          ? a < b
          : node.op === 'greater'
            ? a > b
            : node.op === 'notEqual'
              ? a !== b
              : node.op === 'greaterEqual'
                ? a >= b
                : node.op === 'lessEqual'
                  ? a <= b
                  : a === b;
    } else if (node?.kind === 'logic') {
      const a = Boolean(input(id, 'a', false)),
        b = Boolean(input(id, 'b', false));
      value = node.op === 'and' ? a && b : node.op === 'or' ? a || b : node.op === 'xor' ? a !== b : !a;
    }
    visiting.delete(id);
    cache.set(id, value);
    return value;
  }
  return { input, read };
}
