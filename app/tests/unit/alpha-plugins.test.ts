import { describe, expect, it } from 'vitest';
import {
  actionsForButton,
  parsePlugin,
  requiredActions,
  upgradePlugin,
  validatePlugin,
  type GraphPlugin,
  type LinearPlugin,
} from '@/alpha/plugins';
const legacy = () => ({
  alpha0Plugin: 1,
  name: 'Toolkit',
  author: 'Artist',
  version: '1.0',
  description: '',
  nodes: [{ id: 'a', kind: 'button', text: 'Export', action: 'export' }],
});
const graph = (): LinearPlugin => ({
  alpha0Plugin: 2,
  name: 'Graph',
  author: 'Artist',
  version: '1.0',
  description: '',
  nodes: [
    { id: 'button', kind: 'button', text: 'Run' },
    { id: 'text', kind: 'text', text: 'Notes' },
  ],
  actions: [
    { id: 'first', action: 'save', next: 'second' },
    { id: 'second', action: 'export', next: '' },
    { id: 'unused', action: 'guide', next: '' },
  ],
  links: [{ button: 'button', target: 'first' }],
});
describe('declarative Alpha0 plugins', () => {
  it('round trips v1 and upgrades its behavior to v3', () => {
    const old = parsePlugin(JSON.stringify(legacy()));
    let i = 0;
    const upgraded = upgradePlugin(old, () => `new${++i}`);
    expect(validatePlugin(upgraded)).toEqual(upgraded);
    expect(actionsForButton(upgraded, 'a')).toEqual(['export']);
  });
  it('resolves only connected actions in a finite graph', () => {
    const g = validatePlugin(graph());
    expect(actionsForButton(g, 'button')).toEqual(['save', 'export']);
    expect(requiredActions(g)).toEqual(['save', 'export']);
    expect(actionsForButton(g, 'text')).toEqual([]);
  });
  it('evaluates both toggle paths and reviews all reachable actions', () => {
    const b: GraphPlugin = {
      alpha0Plugin: 3,
      name: 'Branch',
      author: '',
      version: '1',
      description: '',
      nodes: [
        { id: 'press', kind: 'button', text: 'Run' },
        { id: 'flag', kind: 'toggle', text: 'Export instead', initial: false },
      ],
      actions: [
        { id: 'if', kind: 'branch', input: 'flag', next: 'on', otherwise: 'off' },
        { id: 'on', kind: 'action', action: 'export', next: '' },
        { id: 'off', kind: 'action', action: 'save', next: '' },
      ],
      links: [{ button: 'press', target: 'if' }],
    };
    expect(validatePlugin(b)).toEqual(b);
    expect(actionsForButton(b, 'press')).toEqual(['save']);
    expect(actionsForButton(b, 'press', { flag: true })).toEqual(['export']);
    expect(requiredActions(b).sort()).toEqual(['export', 'save']);
    const ifNode = b.actions[0];
    if (ifNode.kind === 'branch') ifNode.otherwise = 'if';
    expect(() => validatePlugin(b)).toThrow(/cycle/);
  });
  it('validates layout containers and rejects cycles, duplicate parents and malformed links', () => {
    const p: GraphPlugin = {
      alpha0Plugin: 3,
      name: 'Layout',
      author: '',
      version: '1',
      description: '',
      nodes: [
        { id: 'one', kind: 'row', text: 'row' },
        { id: 'two', kind: 'column', text: 'col' },
        { id: 'button', kind: 'button', text: 'Run' },
      ],
      actions: [],
      links: [],
      layoutLinks: [
        { child: 'button', parent: 'one' },
        { child: 'one', parent: 'two' },
      ],
    };
    expect(validatePlugin(p)).toEqual(p);
    expect(() =>
      validatePlugin({ ...p, layoutLinks: [...p.layoutLinks!, { child: 'two', parent: 'one' }] })
    ).toThrow(/cycle/);
    expect(() =>
      validatePlugin({ ...p, layoutLinks: [...p.layoutLinks!, { child: 'button', parent: 'two' }] })
    ).toThrow();
    expect(() => validatePlugin({ ...p, layoutLinks: [{ child: 'one', parent: 'button' }] })).toThrow();
    expect(() => validatePlugin({ ...p, layoutLinks: [{ child: 'one', parent: 'one' }] })).toThrow();
    expect(() =>
      validatePlugin({ ...p, layoutLinks: [{ child: 'button', parent: 'one', script: 'bad' }] })
    ).toThrow();
  });
  it('validates optional graph layout without weakening runtime validation', () => {
    const upgraded = upgradePlugin(graph(), () => 'unused');
    const good = {
      ...upgraded,
      layout: [
        { id: 'first', x: 400, y: 200 },
        { id: 'button', x: 40, y: 100 },
      ],
    };
    expect(validatePlugin(good)).toEqual(good);
    expect(actionsForButton(good, 'button')).toEqual(['save', 'export']);
    for (const layout of [
      [{ id: 'missing', x: 1, y: 2 }],
      [{ id: 'first', x: -1, y: 1 }],
      [
        { id: 'first', x: 0, y: 0 },
        { id: 'first', x: 1, y: 1 },
      ],
      [{ id: 'first', x: Infinity, y: 1 }],
      [{ id: 'first', x: 1, y: 1, code: 'evil' }],
    ]) {
      expect(() => validatePlugin({ ...upgraded, layout })).toThrow(/layout/);
    }
  });
  it('rejects code, unknown actions, unexpected fields, cycles, missing links and duplicate nodes', () => {
    expect(() => validatePlugin({ ...legacy(), script: 'alert(1)' })).toThrow();
    expect(() =>
      validatePlugin({ ...legacy(), nodes: [{ id: 'a', kind: 'button', text: 'x', action: 'eval' }] })
    ).toThrow();
    expect(() =>
      validatePlugin({ ...legacy(), nodes: [{ id: 'a', kind: 'text', text: 'x', html: '<script/>' }] })
    ).toThrow();
    expect(() =>
      validatePlugin({
        ...legacy(),
        nodes: [
          { id: 'a', kind: 'text', text: 'x' },
          { id: 'a', kind: 'text', text: 'y' },
        ],
      })
    ).toThrow();
    const g = graph();
    g.actions[1].next = 'first';
    expect(() => validatePlugin(g)).toThrow(/cycle/);
    const bad = graph();
    bad.links[0].target = 'missing';
    expect(() => validatePlugin(bad)).toThrow(/connection/);
    expect(() => parsePlugin(' '.repeat(100001))).toThrow();
  });
});

describe('typed pure data graph', () => {
  const base = (): GraphPlugin => ({
    alpha0Plugin: 3,
    name: 'Data',
    author: '',
    version: '1',
    description: '',
    nodes: [
      { id: 'button', kind: 'button', text: 'Run' },
      { id: 'toggle', kind: 'toggle', text: 'Flag', initial: false },
      { id: 'slider', kind: 'slider', text: 'Value', initial: 0.5, min: 0, max: 1, step: 0.01 },
    ],
    actions: [
      { id: 'if', kind: 'branch', input: 'toggle', next: 'yes', otherwise: 'no' },
      { id: 'yes', kind: 'action', action: 'export', next: '' },
      { id: 'no', kind: 'action', action: 'save', next: '' },
    ],
    links: [{ button: 'button', target: 'if' }],
    dataNodes: [
      { id: 'threshold', kind: 'number', value: 0.4 },
      { id: 'compare', kind: 'compare', op: 'greater' },
    ],
    dataLinks: [
      { from: 'slider', to: 'compare', input: 'a' },
      { from: 'threshold', to: 'compare', input: 'b' },
      { from: 'compare', to: 'if', input: 'condition' },
    ],
  });
  it('pulls widget values through comparison to branch at event time', () => {
    const p = base();
    expect(validatePlugin(p)).toEqual(p);
    expect(actionsForButton(p, 'button', {}, { slider: 0.8 })).toEqual(['export']);
    expect(actionsForButton(p, 'button', {}, { slider: 0.2 })).toEqual(['save']);
  });
  it('rejects mismatched types, duplicate inputs and data cycles', () => {
    const p = base();
    expect(() =>
      validatePlugin({ ...p, dataLinks: [{ from: 'toggle', to: 'compare', input: 'a' }] })
    ).toThrow(/Incompatible/);
    expect(() =>
      validatePlugin({ ...p, dataLinks: [...p.dataLinks!, { from: 'slider', to: 'compare', input: 'a' }] })
    ).toThrow();
    const loop: GraphPlugin = {
      ...p,
      dataNodes: [
        { id: 'a', kind: 'logic', op: 'not' },
        { id: 'b', kind: 'logic', op: 'not' },
      ],
      dataLinks: [
        { from: 'a', to: 'b', input: 'a' },
        { from: 'b', to: 'a', input: 'a' },
      ],
    };
    expect(() => validatePlugin(loop)).toThrow(/cycle/);
  });
});

describe('expanded bounded numeric operations', () => {
  it('evaluates math and comparison nodes, guards invalid results, and validates socket arity', async () => {
    const { dataReader, mathOperations, compareOperations, logicOperations } =
      await import('@/alpha/pluginData');
    const p: GraphPlugin = {
      alpha0Plugin: 3,
      name: 'Math',
      author: '',
      version: '1',
      description: '',
      nodes: [{ id: 'title', kind: 'heading', text: 'Math' }],
      actions: [],
      links: [],
      dataNodes: [
        { id: 'a', kind: 'number', value: 4 },
        { id: 'b', kind: 'number', value: 2 },
        { id: 'c', kind: 'number', value: 0.5 },
        { id: 'op', kind: 'math', op: 'add' },
      ],
      dataLinks: [
        { from: 'a', to: 'op', input: 'a' },
        { from: 'b', to: 'op', input: 'b' },
      ],
    };
    const expected: Record<string, number> = {
      add: 6,
      subtract: 2,
      multiply: 8,
      divide: 2,
      modulo: 0,
      negate: -4,
      absolute: 4,
      min: 2,
      max: 4,
      clamp: 2,
      round: 4,
      floor: 4,
      ceil: 4,
      power: 16,
      sqrt: 2,
      lerp: 3,
      sin: Math.sin(4),
      cos: Math.cos(4),
      tan: Math.tan(4),
    };
    const unary = ['negate', 'absolute', 'round', 'floor', 'ceil', 'sqrt', 'sin', 'cos', 'tan'];
    for (const op of mathOperations) {
      p.dataNodes![3] = { id: 'op', kind: 'math', op };
      p.dataLinks = [
        { from: 'a', to: 'op', input: 'a' },
        ...(!unary.includes(op) ? [{ from: 'b', to: 'op', input: 'b' as const }] : []),
        ...(['clamp', 'lerp'].includes(op) ? [{ from: 'c', to: 'op', input: 'c' as const }] : []),
      ];
      expect(validatePlugin(p)).toEqual(p);
      expect(dataReader(p).read('op')).toBeCloseTo(expected[op]);
    }
    p.dataNodes![3] = { id: 'op', kind: 'math', op: 'sqrt' };
    p.dataNodes![0] = { id: 'a', kind: 'number', value: -1 };
    p.dataLinks = [{ from: 'a', to: 'op', input: 'a' }];
    expect(dataReader(p).read('op')).toBe(0);
    expect(() =>
      validatePlugin({ ...p, dataLinks: [...p.dataLinks!, { from: 'b', to: 'op', input: 'b' }] })
    ).toThrow(/sockets/);
    for (const op of compareOperations) {
      p.dataNodes![3] = { id: 'op', kind: 'compare', op };
      p.dataLinks = [
        { from: 'a', to: 'op', input: 'a' },
        { from: 'b', to: 'op', input: 'b' },
      ];
      expect(validatePlugin(p)).toEqual(p);
      expect(typeof dataReader(p).read('op')).toBe('boolean');
    }
    for (const op of logicOperations) {
      const q: GraphPlugin = {
        ...p,
        dataNodes: [
          { id: 'flag', kind: 'boolean', value: true },
          { id: 'op', kind: 'logic', op },
        ],
        dataLinks: [{ from: 'flag', to: 'op', input: 'a' }],
      };
      expect(validatePlugin(q)).toEqual(q);
      expect(dataReader(q).read('op')).toBe(op === 'not' || op === 'and' ? false : true);
    }
  });
});

describe('sequence execution', () => {
  it('executes ordered branches, reviews both paths and rejects cycles', () => {
    const p: GraphPlugin = {
      alpha0Plugin: 3,
      name: 'Sequence',
      author: '',
      version: '1',
      description: '',
      nodes: [{ id: 'button', kind: 'button', text: 'Run' }],
      actions: [
        { id: 'sequence', kind: 'sequence', next: 'first', otherwise: 'second' },
        { id: 'first', kind: 'action', action: 'guide', next: 'third' },
        { id: 'third', kind: 'action', action: 'save', next: '' },
        { id: 'second', kind: 'action', action: 'export', next: '' },
      ],
      links: [{ button: 'button', target: 'sequence' }],
    };
    expect(validatePlugin(p)).toEqual(p);
    expect(actionsForButton(p, 'button')).toEqual(['guide', 'save', 'export']);
    expect(requiredActions(p).sort()).toEqual(['export', 'guide', 'save']);
    expect(() =>
      validatePlugin({
        ...p,
        actions: p.actions.map((a) => (a.id === 'second' ? { ...a, next: 'sequence' } : a)),
      })
    ).toThrow(/cycle/);
    expect(() =>
      validatePlugin({
        ...p,
        actions: p.actions.map((a) => (a.id === 'sequence' ? { ...a, otherwise: 'missing' } : a)),
      })
    ).toThrow(/missing target/);
  });
});

describe('plugin workspace validation', () => {
  it('round-trips bounded auxiliary pages and scoped declarative values, rejecting nested packages and invalid scopes', () => {
    const root: GraphPlugin = {
      alpha0Plugin: 3,
      name: 'Workspace',
      author: '',
      version: '1',
      description: '',
      nodes: [{ id: 'root', kind: 'heading', text: 'Root' }],
      actions: [],
      links: [],
    };
    const page: GraphPlugin = { ...root, nodes: [{ id: 'other', kind: 'heading', text: 'Other' }] };
    const p: GraphPlugin = {
      ...root,
      workspace: {
        pages: [{ id: 'page2', name: 'Tools', graph: page }],
        variables: [
          { id: 'v1', name: 'Gain', scope: 'page2', value: 0.7 },
          { id: 'v2', name: 'Flag', scope: 'global', value: true },
        ],
      },
    };
    expect(parsePlugin(JSON.stringify(p))).toEqual(p);
    expect(() =>
      validatePlugin({
        ...p,
        workspace: { ...p.workspace!, variables: [{ id: 'v', name: 'x', scope: 'missing', value: 0 }] },
      })
    ).toThrow(/variable/);
    expect(() =>
      validatePlugin({
        ...p,
        workspace: {
          ...p.workspace!,
          pages: [{ id: 'page2', name: 'Tools', graph: { ...page, workspace: p.workspace } }],
        },
      })
    ).toThrow(/page/);
    expect(() =>
      validatePlugin({
        ...p,
        workspace: {
          ...p.workspace!,
          variables: [
            { id: 'x', name: 'same', scope: 'global', value: 0 },
            { id: 'y', name: 'Same', scope: 'global', value: 1 },
          ],
        },
      })
    ).toThrow(/Duplicate/);
  });
});

describe('bounded graph page calls', () => {
  it('runs a page entry before continuing, reviews permissions, and rejects recursive or missing calls', () => {
    const page: GraphPlugin = {
      alpha0Plugin: 3,
      name: 'Page',
      author: '',
      version: '1',
      description: '',
      nodes: [{ id: 'h', kind: 'heading', text: 'Page' }],
      actions: [{ id: 'entry', kind: 'action', action: 'guide', next: '' }],
      links: [],
    };
    const root: GraphPlugin = {
      alpha0Plugin: 3,
      name: 'Call',
      author: '',
      version: '1',
      description: '',
      nodes: [{ id: 'button', kind: 'button', text: 'Run' }],
      actions: [
        { id: 'call', kind: 'invoke', page: 'p2', next: 'after' },
        { id: 'after', kind: 'action', action: 'save', next: '' },
      ],
      links: [{ button: 'button', target: 'call' }],
      workspace: { pages: [{ id: 'p2', name: 'Tools', graph: page, entry: 'entry' }], variables: [] },
    };
    expect(validatePlugin(root)).toEqual(root);
    expect(actionsForButton(root, 'button')).toEqual(['guide', 'save']);
    expect(requiredActions(root).sort()).toEqual(['guide', 'save']);
    expect(() =>
      validatePlugin({
        ...root,
        workspace: { ...root.workspace!, pages: [{ id: 'p2', name: 'Tools', graph: page }] },
      })
    ).toThrow(/entry/);
    const recursive = { ...page, actions: [{ id: 'entry', kind: 'invoke' as const, page: 'p2', next: '' }] };
    expect(() =>
      validatePlugin({
        ...root,
        workspace: {
          ...root.workspace!,
          pages: [{ id: 'p2', name: 'Tools', graph: recursive, entry: 'entry' }],
        },
      })
    ).toThrow(/cycle/);
    expect(() => validatePlugin({ ...root, workspace: undefined })).toThrow(/page call/i);
  });
});

describe('typed runtime variables', () => {
  it('writes on execution, reads updated values on demand, and enforces variable scope and type', async () => {
    const { executePluginEvent } = await import('@/alpha/plugins');
    const p: GraphPlugin = {
      alpha0Plugin: 3,
      name: 'State',
      author: '',
      version: '1',
      description: '',
      nodes: [
        { id: 'button', kind: 'button', text: 'Run' },
        { id: 'toggle', kind: 'toggle', text: 'Source', initial: false },
      ],
      actions: [
        { id: 'set', kind: 'setVariable', variable: 'flag', valueType: 'boolean', next: 'if' },
        { id: 'if', kind: 'branch', input: 'toggle', next: 'yes', otherwise: 'no' },
        { id: 'yes', kind: 'action', action: 'export', next: '' },
        { id: 'no', kind: 'action', action: 'save', next: '' },
      ],
      links: [{ button: 'button', target: 'set' }],
      dataNodes: [{ id: 'get', kind: 'getVariable', variable: 'flag', valueType: 'boolean' }],
      dataLinks: [
        { from: 'toggle', to: 'set', input: 'value' },
        { from: 'get', to: 'if', input: 'condition' },
      ],
      workspace: { pages: [], variables: [{ id: 'flag', name: 'Flag', scope: 'global', value: false }] },
    };
    expect(validatePlugin(p)).toEqual(p);
    const first = executePluginEvent(p, 'button', { toggle: true });
    expect(first.actions).toEqual(['export']);
    expect(first.variables.flag).toBe(true);
    const second = executePluginEvent(p, 'button', { toggle: false }, {}, first.variables);
    expect(second.actions).toEqual(['save']);
    expect(second.variables.flag).toBe(false);
    expect(requiredActions(p).sort()).toEqual(['export', 'save']);
    expect(() =>
      validatePlugin({
        ...p,
        workspace: { ...p.workspace!, variables: [{ id: 'flag', name: 'Flag', scope: 'global', value: 0 }] },
      })
    ).toThrow(/variable reference/i);
    expect(() => validatePlugin({ ...p, workspace: { ...p.workspace!, variables: [] } })).toThrow(
      /variable reference/i
    );
    const inner: GraphPlugin = { ...p, workspace: undefined, links: [] };
    delete inner.workspace;
    const scoped: GraphPlugin = {
      ...p,
      workspace: {
        pages: [{ id: 'other', name: 'Other', graph: inner }],
        variables: [{ id: 'flag', name: 'Flag', scope: 'main', value: false }],
      },
    };
    expect(() => validatePlugin(scoped)).toThrow(/scope/);
  });
});

it('shares plugin-wide numeric state across page calls without leaking page-local variables', async () => {
  const { executePluginEvent } = await import('@/alpha/plugins');
  const page: GraphPlugin = {
    alpha0Plugin: 3,
    name: 'Page',
    author: '',
    version: '1',
    description: '',
    nodes: [{ id: 'h', kind: 'heading', text: 'Page' }],
    actions: [{ id: 'write', kind: 'setVariable', variable: 'gain', valueType: 'number', next: '' }],
    links: [],
    dataNodes: [{ id: 'amount', kind: 'number', value: 0.75 }],
    dataLinks: [{ from: 'amount', to: 'write', input: 'value' }],
  };
  const root: GraphPlugin = {
    alpha0Plugin: 3,
    name: 'Root',
    author: '',
    version: '1',
    description: '',
    nodes: [
      { id: 'button', kind: 'button', text: 'Go' },
      { id: 'toggle', kind: 'toggle', text: 'x', initial: false },
    ],
    actions: [
      { id: 'call', kind: 'invoke', page: 'page', next: 'if' },
      { id: 'if', kind: 'branch', input: 'toggle', next: 'yes', otherwise: 'no' },
      { id: 'yes', kind: 'action', action: 'guide', next: '' },
      { id: 'no', kind: 'action', action: 'save', next: '' },
    ],
    links: [{ button: 'button', target: 'call' }],
    dataNodes: [
      { id: 'get', kind: 'getVariable', variable: 'gain', valueType: 'number' },
      { id: 'threshold', kind: 'number', value: 0.5 },
      { id: 'compare', kind: 'compare', op: 'greater' },
    ],
    dataLinks: [
      { from: 'get', to: 'compare', input: 'a' },
      { from: 'threshold', to: 'compare', input: 'b' },
      { from: 'compare', to: 'if', input: 'condition' },
    ],
    workspace: {
      pages: [{ id: 'page', name: 'Page', graph: page, entry: 'write' }],
      variables: [{ id: 'gain', name: 'Gain', scope: 'global', value: 0 }],
    },
  };
  expect(validatePlugin(root)).toEqual(root);
  const result = executePluginEvent(root, 'button');
  expect(result.variables.gain).toBe(0.75);
  expect(result.actions).toEqual(['guide']);
  const invalid = {
    ...root,
    workspace: { ...root.workspace!, variables: [{ id: 'gain', name: 'Gain', scope: 'page', value: 0 }] },
  };
  expect(() => validatePlugin(invalid)).toThrow(/scope/);
});

it('executes bounded string variable writes and rejects mismatched text wires', async () => {
  const { executePluginEvent } = await import('@/alpha/plugins');
  const { dataReader } = await import('@/alpha/pluginData');
  const p: GraphPlugin = {
    alpha0Plugin: 3,
    name: 'Text',
    author: '',
    version: '1',
    description: '',
    nodes: [
      { id: 'button', kind: 'button', text: 'Run' },
      { id: 'title', kind: 'heading', text: 'Title' },
    ],
    actions: [{ id: 'set', kind: 'setVariable', variable: 'v', valueType: 'string', next: '' }],
    links: [{ button: 'button', target: 'set' }],
    dataNodes: [
      { id: 'constant', kind: 'string', value: 'Hello world' },
      { id: 'get', kind: 'getVariable', variable: 'v', valueType: 'string' },
    ],
    dataLinks: [
      { from: 'constant', to: 'set', input: 'value' },
      { from: 'get', to: 'title', input: 'text' },
    ],
    workspace: { pages: [], variables: [{ id: 'v', name: 'Greeting', scope: 'global', value: 'Before' }] },
  };
  expect(validatePlugin(p)).toEqual(p);
  const r = executePluginEvent(p, 'button');
  expect(r.variables.v).toBe('Hello world');
  expect(dataReader(p, {}, {}, r.variables).input('title', 'text', '')).toBe('Hello world');
  expect(() =>
    validatePlugin({ ...p, dataLinks: [{ from: 'constant', to: 'title', input: 'visible' }] })
  ).toThrow(/sockets/);
  expect(() =>
    validatePlugin({ ...p, dataNodes: [{ id: 'bad', kind: 'string', value: 'x'.repeat(401) }] })
  ).toThrow();
});
