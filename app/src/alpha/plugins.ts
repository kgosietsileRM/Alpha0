import { dataReader, validateDataGraph, type DataNode, type DataLink } from './pluginData';
/** Declarative Alpha0 plugin formats. No scripts, imports, dynamic code or URLs. */
export type PluginAction = 'save' | 'export' | 'guide';
export type PluginNode = {
  id: string;
  kind: 'heading' | 'text' | 'button' | 'toggle' | 'slider' | 'numberField' | 'row' | 'column';
  text: string;
  action?: PluginAction;
  initial?: boolean | number;
  min?: number;
  max?: number;
  step?: number;
};
export type ActionNode =
  | { id: string; kind: 'action'; action: PluginAction; next: string }
  | { id: string; kind: 'branch'; input: string; next: string; otherwise: string }
  | { id: string; kind: 'sequence'; next: string; otherwise: string }
  | { id: string; kind: 'invoke'; page: string; next: string }
  | {
      id: string;
      kind: 'setVariable';
      variable: string;
      valueType: 'number' | 'boolean' | 'string';
      next: string;
    };
export type EventLink = { button: string; target: string };
type BasePackage = {
  name: string;
  author: string;
  version: string;
  description: string;
  nodes: PluginNode[];
};
export type LegacyPlugin = BasePackage & { alpha0Plugin: 1 };
export type LinearPlugin = BasePackage & {
  alpha0Plugin: 2;
  actions: { id: string; action: PluginAction; next: string }[];
  links: EventLink[];
};
export type GraphPosition = { id: string; x: number; y: number };
export type GraphPlugin = BasePackage & {
  alpha0Plugin: 3;
  actions: ActionNode[];
  links: EventLink[];
  layout?: GraphPosition[];
  layoutLinks?: { child: string; parent: string }[];
  dataNodes?: DataNode[];
  dataLinks?: DataLink[];
  workspace?: PluginWorkspace;
};
export type PluginVariable = { id: string; name: string; scope: string; value: boolean | number | string };
export type PluginWorkspace = {
  pages: { id: string; name: string; graph: GraphPlugin; entry?: string }[];
  variables: PluginVariable[];
};
export type PluginPackage = LegacyPlugin | LinearPlugin | GraphPlugin;
export const actionLabels: Record<PluginAction, string> = {
  save: 'Save project',
  export: 'Open export',
  guide: 'Open guide',
};
const keys = (v: object, allow: string[]) => Object.keys(v).every((k) => allow.includes(k));
const text = (v: unknown, max: number) => typeof v === 'string' && v.length <= max;
const idOk = (v: unknown): v is string => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(v);
const targetOk = (v: unknown): v is string => v === '' || idOk(v);
const actionOk = (v: unknown): v is PluginAction => typeof v === 'string' && Object.hasOwn(actionLabels, v);
export function validatePlugin(v: unknown, draftPage = false): PluginPackage {
  if (
    !v ||
    typeof v !== 'object' ||
    Array.isArray(v) ||
    !keys(v, [
      'alpha0Plugin',
      'name',
      'author',
      'version',
      'description',
      'nodes',
      'actions',
      'links',
      'layout',
      'layoutLinks',
      'dataNodes',
      'dataLinks',
      'workspace',
    ])
  )
    throw Error('Invalid plugin package');
  const p = v as PluginPackage;
  if (
    ![1, 2, 3].includes(p.alpha0Plugin) ||
    !text(p.name, 80) ||
    !p.name.trim() ||
    !text(p.author, 80) ||
    !text(p.version, 40) ||
    !text(p.description, 400) ||
    !Array.isArray(p.nodes) ||
    p.nodes.length < 1 ||
    p.nodes.length > 32
  )
    throw Error('Invalid plugin manifest or node count');
  if (
    p.alpha0Plugin !== 3 &&
    ('layout' in p || 'layoutLinks' in p || 'dataNodes' in p || 'dataLinks' in p || 'workspace' in p)
  )
    throw Error('Unexpected graph layout');
  if (p.alpha0Plugin === 1 && ('actions' in p || 'links' in p)) throw Error('Unexpected graph data');
  const ids = new Set<string>();
  for (const n of p.nodes) {
    if (
      !n ||
      typeof n !== 'object' ||
      Array.isArray(n) ||
      !keys(n, ['id', 'kind', 'text', 'action', 'initial', 'min', 'max', 'step']) ||
      !idOk(n.id) ||
      ids.has(n.id) ||
      ![
        'heading',
        'text',
        'button',
        ...(p.alpha0Plugin === 3 ? ['toggle', 'slider', 'numberField', 'row', 'column'] : []),
      ].includes(n.kind) ||
      !text(n.text, 400)
    )
      throw Error('Invalid panel node');
    if (
      p.alpha0Plugin === 1
        ? n.kind === 'button'
          ? !actionOk(n.action)
          : n.action !== undefined
        : n.action !== undefined
    )
      throw Error('Unsupported panel action');
    if (n.kind === 'slider' || n.kind === 'numberField') {
      if (
        ![n.min, n.max, n.step, n.initial].every(
          (x) => typeof x === 'number' && Number.isFinite(x) && Math.abs(x) <= 1e6
        ) ||
        (n.min as number) >= (n.max as number) ||
        (n.step as number) <= 0 ||
        (n.initial as number) < (n.min as number) ||
        (n.initial as number) > (n.max as number)
      )
        throw Error('Invalid slider');
    } else {
      if (n.min !== undefined || n.max !== undefined || n.step !== undefined)
        throw Error('Unexpected slider settings');
      if (n.kind === 'toggle' ? typeof n.initial !== 'boolean' : n.initial !== undefined)
        throw Error('Invalid toggle');
    }
    ids.add(n.id);
  }
  if (p.alpha0Plugin !== 1) {
    if (!Array.isArray(p.actions) || p.actions.length > 32 || !Array.isArray(p.links) || p.links.length > 32)
      throw Error('Invalid action graph');
    const actionIds = new Set<string>(),
      toggles = new Set(p.nodes.filter((n) => n.kind === 'toggle').map((n) => n.id));
    for (const a of p.actions) {
      if (
        !a ||
        typeof a !== 'object' ||
        Array.isArray(a) ||
        !idOk(a.id) ||
        ids.has(a.id) ||
        actionIds.has(a.id) ||
        !targetOk(a.next)
      )
        throw Error('Invalid action node');
      if (p.alpha0Plugin === 2) {
        if (!keys(a, ['id', 'action', 'next']) || !actionOk((a as LinearPlugin['actions'][number]).action))
          throw Error('Invalid action node');
      } else {
        const node = a as ActionNode;
        if (node.kind === 'action') {
          if (!keys(node, ['id', 'kind', 'action', 'next']) || !actionOk(node.action))
            throw Error('Invalid action node');
        } else if (node.kind === 'branch') {
          if (
            !keys(node, ['id', 'kind', 'input', 'next', 'otherwise']) ||
            !toggles.has(node.input) ||
            !targetOk(node.otherwise)
          )
            throw Error('Invalid branch node');
        } else if (node.kind === 'sequence') {
          if (!keys(node, ['id', 'kind', 'next', 'otherwise']) || !targetOk(node.otherwise))
            throw Error('Invalid sequence node');
        } else if (node.kind === 'invoke') {
          if (!keys(node, ['id', 'kind', 'page', 'next']) || !idOk(node.page) || node.page === 'main')
            throw Error('Invalid page invocation');
        } else if (node.kind === 'setVariable') {
          if (
            !keys(node, ['id', 'kind', 'variable', 'valueType', 'next']) ||
            !idOk(node.variable) ||
            !['number', 'boolean', 'string'].includes(node.valueType)
          )
            throw Error('Invalid variable setter');
        } else throw Error('Unknown graph node');
      }
      actionIds.add(a.id);
    }
    if (p.alpha0Plugin === 3 && p.workspace !== undefined) {
      const w = p.workspace;
      if (
        !w ||
        typeof w !== 'object' ||
        Array.isArray(w) ||
        !keys(w, ['pages', 'variables']) ||
        !Array.isArray(w.pages) ||
        w.pages.length > 15 ||
        !Array.isArray(w.variables) ||
        w.variables.length > 64
      )
        throw Error('Invalid plugin workspace');
      const pageIds = new Set(['main']);
      for (const page of w.pages) {
        if (
          !page ||
          typeof page !== 'object' ||
          Array.isArray(page) ||
          !keys(page, ['id', 'name', 'graph', 'entry']) ||
          !idOk(page.id) ||
          pageIds.has(page.id) ||
          !text(page.name, 80) ||
          !page.name.trim() ||
          !page.graph ||
          typeof page.graph !== 'object' ||
          'workspace' in page.graph ||
          page.graph.alpha0Plugin !== 3
        )
          throw Error('Invalid workspace page');
        validatePlugin(page.graph, true);
        if (
          page.entry !== undefined &&
          (!targetOk(page.entry) || (page.entry && !page.graph.actions.some((a) => a.id === page.entry)))
        )
          throw Error('Invalid page entry');
        pageIds.add(page.id);
      }
      const pages = new Map(w.pages.map((page) => [page.id, page]));
      const graphs = new Map<string, GraphPlugin>([
        ['main', p],
        ...w.pages.map((page) => [page.id, page.graph] as const),
      ]);
      const active = new Set<string>(),
        done = new Set<string>();
      const visitPage = (id: string) => {
        if (active.has(id)) throw Error('Page calls cannot contain a cycle');
        if (done.has(id)) return;
        active.add(id);
        for (const node of graphs.get(id)?.actions ?? [])
          if (node.kind === 'invoke') {
            const target = pages.get(node.page);
            if (!target || !target.entry) throw Error('Page call requires an existing page entry');
            visitPage(node.page);
          }
        active.delete(id);
        done.add(id);
      };
      for (const id of graphs.keys()) visitPage(id);
      const variableIds = new Set<string>(),
        names = new Set<string>();
      for (const v of w.variables) {
        if (
          !v ||
          typeof v !== 'object' ||
          Array.isArray(v) ||
          !keys(v, ['id', 'name', 'scope', 'value']) ||
          !idOk(v.id) ||
          variableIds.has(v.id) ||
          !text(v.name, 80) ||
          !v.name.trim() ||
          (v.scope !== 'global' && !pageIds.has(v.scope)) ||
          !(
            typeof v.value === 'boolean' ||
            (typeof v.value === 'number' && Number.isFinite(v.value) && Math.abs(v.value) <= 1e6) ||
            text(v.value, 400)
          )
        )
          throw Error('Invalid workspace variable');
        const nameKey = v.scope + ':' + v.name.trim().toLowerCase();
        if (names.has(nameKey)) throw Error('Duplicate variable name');
        variableIds.add(v.id);
        names.add(nameKey);
      }
      for (const [pageId, graph] of graphs) {
        const references = [
          ...graph.actions.filter((a) => a.kind === 'setVariable'),
          ...(graph.dataNodes ?? []).filter((n) => n.kind === 'getVariable'),
        ];
        for (const ref of references) {
          if (ref.kind !== 'setVariable' && ref.kind !== 'getVariable') continue;
          const variable = w.variables.find((v) => v.id === ref.variable);
          if (
            !variable ||
            (variable.scope !== 'global' && variable.scope !== pageId) ||
            typeof variable.value !== ref.valueType
          )
            throw Error('Invalid variable reference or scope');
        }
      }
    }
    if (p.alpha0Plugin === 3 && !draftPage && !p.workspace && p.actions.some((a) => a.kind === 'invoke'))
      throw Error('Page call requires an existing page entry');
    if (
      p.alpha0Plugin === 3 &&
      !draftPage &&
      !p.workspace &&
      (p.actions.some((a) => a.kind === 'setVariable') ||
        (p.dataNodes ?? []).some((n) => n.kind === 'getVariable'))
    )
      throw Error('Variable reference requires a workspace');
    if (p.alpha0Plugin === 3) validateDataGraph(p);
    if (p.alpha0Plugin === 3 && p.layout !== undefined) {
      if (
        !Array.isArray(p.layout) ||
        p.layout.length > ids.size + actionIds.size + (p.dataNodes?.length ?? 0)
      )
        throw Error('Invalid graph layout');
      const placed = new Set<string>();
      for (const item of p.layout) {
        if (
          !item ||
          typeof item !== 'object' ||
          Array.isArray(item) ||
          !keys(item, ['id', 'x', 'y']) ||
          !idOk(item.id) ||
          (!ids.has(item.id) && !actionIds.has(item.id) && !p.dataNodes?.some((n) => n.id === item.id)) ||
          placed.has(item.id) ||
          typeof item.x !== 'number' ||
          !Number.isFinite(item.x) ||
          item.x < 0 ||
          item.x > 2160 ||
          typeof item.y !== 'number' ||
          !Number.isFinite(item.y) ||
          item.y < 0 ||
          item.y > 1350
        )
          throw Error('Invalid graph layout');
        placed.add(item.id);
      }
    }
    if (p.alpha0Plugin === 3 && p.layoutLinks !== undefined) {
      if (!Array.isArray(p.layoutLinks) || p.layoutLinks.length > 32)
        throw Error('Invalid layout connections');
      const parents = new Map<string, string>();
      for (const link of p.layoutLinks) {
        if (
          !link ||
          typeof link !== 'object' ||
          Array.isArray(link) ||
          !keys(link, ['child', 'parent']) ||
          !idOk(link.child) ||
          !idOk(link.parent) ||
          link.child === link.parent ||
          parents.has(link.child) ||
          !p.nodes.some((n) => n.id === link.child) ||
          !p.nodes.some((n) => n.id === link.parent && (n.kind === 'row' || n.kind === 'column'))
        )
          throw Error('Invalid layout connection');
        parents.set(link.child, link.parent);
      }
      for (const child of parents.keys()) {
        const seen = new Set<string>();
        let current: string | undefined = child;
        while (current) {
          if (seen.has(current)) throw Error('Layout graph cannot contain a cycle');
          seen.add(current);
          if (seen.size > 9) throw Error('Layout nesting is too deep');
          current = parents.get(current);
        }
      }
    }
    const byId = new Map(p.actions.map((a) => [a.id, a]));
    const visiting = new Set<string>(),
      done = new Set<string>();
    function visit(id: string) {
      if (!id) return;
      if (visiting.has(id)) throw Error('Action graph cannot contain a cycle');
      if (done.has(id)) return;
      const node = byId.get(id);
      if (!node) throw Error('Action graph has a missing target');
      visiting.add(id);
      visit(node.next);
      if ('kind' in node && (node.kind === 'branch' || node.kind === 'sequence')) visit(node.otherwise);
      visiting.delete(id);
      done.add(id);
    }
    for (const a of p.actions) visit(a.id);
    const buttons = new Set(
        p.nodes
          .filter(
            (n) =>
              n.kind === 'button' ||
              (p.alpha0Plugin === 3 &&
                (n.kind === 'toggle' || n.kind === 'slider' || n.kind === 'numberField'))
          )
          .map((n) => n.id)
      ),
      linked = new Set<string>();
    for (const link of p.links) {
      if (
        !link ||
        typeof link !== 'object' ||
        Array.isArray(link) ||
        !keys(link, ['button', 'target']) ||
        !buttons.has(link.button) ||
        !actionIds.has(link.target) ||
        linked.has(link.button)
      )
        throw Error('Invalid button connection');
      linked.add(link.button);
    }
  }
  return p;
}
export function parsePlugin(raw: string): PluginPackage {
  if (new TextEncoder().encode(raw).length > 100000) throw Error('Plugin exceeds 100 KB');
  return validatePlugin(JSON.parse(raw));
}
/** Evaluate only a validated graph. Branches use local toggle state and never execute code. */
export function executePluginEvent(
  plugin: PluginPackage,
  button: string,
  values: Record<string, boolean> = {},
  numbers: Record<string, number> = {},
  previousVariables: Record<string, number | boolean | string> = {}
): { actions: PluginAction[]; variables: Record<string, number | boolean | string> } {
  if (plugin.alpha0Plugin === 1) {
    const action = plugin.nodes.find((n) => n.id === button && n.kind === 'button')?.action;
    return { actions: action ? [action] : [], variables: { ...previousVariables } };
  }
  const result: PluginAction[] = [];
  const variables: Record<string, number | boolean | string> = Object.assign(
    Object.create(null),
    previousVariables
  );
  const defaults: Record<string, number | boolean | string> = Object.create(null);
  if (plugin.alpha0Plugin === 3) for (const v of plugin.workspace?.variables ?? []) defaults[v.id] = v.value;
  type ExecGraph = LinearPlugin | GraphPlugin;
  const stack: { graph: ExecGraph; id: string }[] = [
    { graph: plugin, id: plugin.links.find((l) => l.button === button)?.target ?? '' },
  ];
  const pages = plugin.alpha0Plugin === 3 ? (plugin.workspace?.pages ?? []) : [];
  let count = 0;
  while (stack.length && count++ < 256) {
    const { graph, id } = stack.pop()!;
    if (!id) continue;
    const node = graph.actions.find((a) => a.id === id);
    if (!node) continue;
    const push = (next: string) => {
      if (next) stack.push({ graph, id: next });
    };
    if ('kind' in node && node.kind === 'branch') {
      const fallback = graph.nodes.find((n) => n.id === node.input)?.initial === true;
      const condition =
        graph.alpha0Plugin === 3
          ? dataReader(graph, values, numbers, variables, defaults).input(
              node.id,
              'condition',
              values[node.input] ?? fallback
            )
          : (values[node.input] ?? fallback);
      push(condition ? node.next : node.otherwise);
    } else if ('kind' in node && node.kind === 'sequence') {
      push(node.otherwise);
      push(node.next);
    } else if ('kind' in node && node.kind === 'setVariable') {
      const fallback =
        variables[node.variable] ??
        defaults[node.variable] ??
        (node.valueType === 'boolean' ? false : node.valueType === 'string' ? '' : 0);
      const next =
        graph.alpha0Plugin === 3
          ? dataReader(graph, values, numbers, variables, defaults).input(node.id, 'value', fallback)
          : fallback;
      if (typeof next === node.valueType)
        variables[node.variable] =
          typeof next === 'number'
            ? Math.max(-1e6, Math.min(1e6, next))
            : typeof next === 'string'
              ? next.slice(0, 400)
              : next;
      push(node.next);
    } else if ('kind' in node && node.kind === 'invoke') {
      push(node.next);
      const page = pages.find((p) => p.id === node.page);
      if (page?.entry) stack.push({ graph: page.graph, id: page.entry });
    } else {
      result.push(node.action);
      push(node.next);
    }
  }

  return { actions: result, variables };
}
export function actionsForButton(
  plugin: PluginPackage,
  button: string,
  values: Record<string, boolean> = {},
  numbers: Record<string, number> = {}
): PluginAction[] {
  return executePluginEvent(plugin, button, values, numbers).actions;
}
/** Review every possible reachable path, not just the default toggle state. */
export function requiredActions(plugin: PluginPackage): PluginAction[] {
  if (plugin.alpha0Plugin === 1)
    return [...new Set(plugin.nodes.flatMap((n) => (n.action ? [n.action] : [])))];
  const pages = plugin.alpha0Plugin === 3 ? (plugin.workspace?.pages ?? []) : [];
  const seen = new Set<string>(),
    found = new Set<PluginAction>();
  function visit(graph: LinearPlugin | GraphPlugin, id: string, graphId: string) {
    const key = graphId + ':' + id;
    if (!id || seen.has(key)) return;
    seen.add(key);
    const node = graph.actions.find((a) => a.id === id);
    if (!node) return;
    if ('kind' in node && (node.kind === 'branch' || node.kind === 'sequence'))
      visit(graph, node.otherwise, graphId);
    else if ('kind' in node && node.kind === 'invoke') {
      const page = pages.find((p) => p.id === node.page);
      if (page?.entry) visit(page.graph, page.entry, page.id);
    } else if (!('kind' in node) || node.kind === 'action') found.add(node.action);
    visit(graph, node.next, graphId);
  }
  for (const link of plugin.links) visit(plugin, link.target, 'main');
  return [...found];
}
export function upgradePlugin(p: PluginPackage, makeId: () => string): GraphPlugin {
  if (p.alpha0Plugin === 3) return p;
  if (p.alpha0Plugin === 2)
    return { ...p, alpha0Plugin: 3, actions: p.actions.map((a) => ({ ...a, kind: 'action' as const })) };
  const actions: ActionNode[] = [],
    links: EventLink[] = [];
  const nodes = p.nodes.map((n) => {
    if (n.kind !== 'button' || !n.action) return { ...n };
    const id = makeId();
    actions.push({ id, kind: 'action', action: n.action, next: '' });
    links.push({ button: n.id, target: id });
    const { action: _action, ...rest } = n;
    return rest;
  });
  return {
    alpha0Plugin: 3,
    name: p.name,
    author: p.author,
    version: p.version,
    description: p.description,
    nodes,
    actions,
    links,
  };
}
