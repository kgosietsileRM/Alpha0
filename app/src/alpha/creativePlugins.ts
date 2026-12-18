/** Validated, declarative creative graphs. No executable code, URLs, or I/O nodes. */
import { create } from 'zustand';
import type { NodeGraph } from '@/nodes/types';
import { validateGraph } from '@/nodes/graph';
import { specFor } from '@/nodes/catalog';
import { recipe } from '@/nodes/recipes';
import { localItems, localWrite } from './library';
import { uid } from '@/model/math';
import { safeName } from '@/engine/io';
import { validatePlugin, type GraphPlugin, type PluginVariable } from './plugins';

export type CreativeKind = 'sound' | 'photo' | 'vector';
export type CreativePackage = {
  alpha0Creative: 1;
  id: string;
  name: string;
  author: string;
  version: string;
  description: string;
  kind: CreativeKind;
  graph: NodeGraph;
  controls?: { node: string; input: string; label: string }[];
  panel?: GraphPlugin;
  bindings?: { toggle: string; node: string; input: string; on: number; off: number }[];
  numberBindings?: { slider: string; node: string; input: string }[];
  workspace?: { pages: { id: string; name: string; graph: NodeGraph }[]; variables: PluginVariable[] };
};
export const creativeNodeKinds = [
  'ref',
  'wave',
  'tone',
  'mixer',
  'fadeAudio',
  'audioOut',
  'filter',
  'imageOut',
  'polygon',
  'layerPath',
  'transform',
  'array',
  'time',
  'geometryProperties',
  'geometryOut',
  'composite',
  'drawOvalSelect',
  'noiseField',
  'calcField',
  'setPosition',
] as const;
const allowed = new Set<string>(creativeNodeKinds);
const keys = (v: object, list: string[]) => Object.keys(v).every((k) => list.includes(k));
function validate(v: unknown, draft = false): CreativePackage {
  if (
    !v ||
    typeof v !== 'object' ||
    Array.isArray(v) ||
    !keys(v, [
      'alpha0Creative',
      'id',
      'name',
      'author',
      'version',
      'description',
      'kind',
      'graph',
      'controls',
      'panel',
      'bindings',
      'numberBindings',
      'workspace',
    ])
  )
    throw Error('Invalid creative plugin package');
  const p = v as CreativePackage;
  if (
    p.alpha0Creative !== 1 ||
    typeof p.id !== 'string' ||
    (draft ? p.id.length > 64 : !/^[a-zA-Z0-9_-]{1,64}$/.test(p.id)) ||
    typeof p.name !== 'string' ||
    (!draft && !p.name.trim()) ||
    p.name.length > 80 ||
    typeof p.author !== 'string' ||
    p.author.length > 80 ||
    typeof p.version !== 'string' ||
    (!draft && !p.version.trim()) ||
    p.version.length > 40 ||
    typeof p.description !== 'string' ||
    p.description.length > 400 ||
    !['sound', 'photo', 'vector'].includes(p.kind)
  )
    throw Error('Invalid creative plugin manifest');
  if (p.workspace !== undefined) {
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
      throw Error('Invalid creative workspace');
    const ids = new Set(['main']);
    for (const page of w.pages) {
      if (
        !page ||
        typeof page !== 'object' ||
        Array.isArray(page) ||
        !keys(page, ['id', 'name', 'graph']) ||
        typeof page.id !== 'string' ||
        !/^[a-zA-Z0-9_-]{1,64}$/.test(page.id) ||
        ids.has(page.id) ||
        typeof page.name !== 'string' ||
        page.name.length > 80 ||
        (!draft && !page.name.trim())
      )
        throw Error('Invalid creative page');
      const { workspace, controls, bindings, numberBindings, ...base } = p;
      validate({ ...base, graph: page.graph }, true);
      ids.add(page.id);
    }
    const varIds = new Set<string>(),
      names = new Set<string>();
    for (const v of w.variables) {
      if (
        !v ||
        typeof v !== 'object' ||
        Array.isArray(v) ||
        !keys(v, ['id', 'name', 'scope', 'value']) ||
        typeof v.id !== 'string' ||
        !/^[a-zA-Z0-9_-]{1,64}$/.test(v.id) ||
        varIds.has(v.id) ||
        typeof v.name !== 'string' ||
        v.name.length > 80 ||
        (!draft && !v.name.trim()) ||
        (v.scope !== 'global' && !ids.has(v.scope)) ||
        !(
          typeof v.value === 'boolean' ||
          (typeof v.value === 'number' && Number.isFinite(v.value) && Math.abs(v.value) <= 1e6) ||
          (typeof v.value === 'string' && v.value.length <= 400)
        )
      )
        throw Error('Invalid creative variable');
      const nameKey = v.scope + ':' + v.name.trim().toLowerCase();
      if (!draft && names.has(nameKey)) throw Error('Duplicate creative variable name');
      names.add(nameKey);
      varIds.add(v.id);
    }
  }
  const g = p.graph;
  if (
    !g ||
    typeof g !== 'object' ||
    !keys(g, ['version', 'nodes', 'links']) ||
    !Array.isArray(g.nodes) ||
    g.nodes.length > 64 ||
    !Array.isArray(g.links) ||
    g.links.length > 256
  )
    throw Error('Invalid creative graph');
  for (const n of g.nodes)
    if (
      !n ||
      !keys(n, ['id', 'kind', 'x', 'y', 'values', 'label', 'muted', 'collapsed']) ||
      !allowed.has(n.kind)
    )
      throw Error('Unsupported creative node');
  for (const l of g.links)
    if (!l || !keys(l, ['from', 'output', 'to', 'input'])) throw Error('Invalid creative link');
  validateGraph(g);
  if (p.controls !== undefined) {
    if (!Array.isArray(p.controls) || p.controls.length > 32) throw Error('Invalid exposed controls');
    const seen = new Set<string>();
    for (const control of p.controls) {
      if (
        !control ||
        typeof control !== 'object' ||
        Array.isArray(control) ||
        !keys(control, ['node', 'input', 'label']) ||
        typeof control.node !== 'string' ||
        typeof control.input !== 'string' ||
        typeof control.label !== 'string' ||
        (!draft && !control.label.trim()) ||
        control.label.length > 80
      )
        throw Error('Invalid exposed control');
      const node = g.nodes.find((n) => n.id === control.node);
      const input = node && specFor(node).inputs.find((i) => i.id === control.input);
      if (!input || !['value', 'field', 'boolean'].includes(input.type))
        throw Error('Unsupported exposed control target');
      const key = control.node + ':' + control.input;
      if (seen.has(key)) throw Error('Duplicate exposed control target');
      if (g.links.some((l) => l.to === control.node && l.input === control.input))
        throw Error('Exposed control input is connected');
      seen.add(key);
    }
  }
  if (p.panel !== undefined) {
    const panel = validatePlugin(p.panel);
    if (panel.alpha0Plugin !== 3) throw Error('Linked panel must use the visual graph format');
  }
  if (p.bindings !== undefined) {
    if (!p.panel || !Array.isArray(p.bindings) || p.bindings.length > 32)
      throw Error('Invalid panel bindings');
    const used = new Set<string>();
    for (const binding of p.bindings) {
      if (
        !binding ||
        typeof binding !== 'object' ||
        Array.isArray(binding) ||
        !keys(binding, ['toggle', 'node', 'input', 'on', 'off']) ||
        typeof binding.toggle !== 'string' ||
        typeof binding.node !== 'string' ||
        typeof binding.input !== 'string' ||
        typeof binding.on !== 'number' ||
        !Number.isFinite(binding.on) ||
        Math.abs(binding.on) > 1e6 ||
        typeof binding.off !== 'number' ||
        !Number.isFinite(binding.off) ||
        Math.abs(binding.off) > 1e6 ||
        (!draft && binding.on === binding.off)
      )
        throw Error('Invalid panel binding');
      if (!p.panel.nodes.some((n) => n.id === binding.toggle && n.kind === 'toggle'))
        throw Error('Panel binding has no toggle');
      const node = g.nodes.find((n) => n.id === binding.node);
      const input = node && specFor(node).inputs.find((i) => i.id === binding.input);
      if (!input || !['value', 'boolean', 'field'].includes(input.type))
        throw Error('Unsupported panel binding target');
      const key = binding.node + ':' + binding.input;
      if (used.has(key)) throw Error('Duplicate panel binding target');
      if (g.links.some((l) => l.to === binding.node && l.input === binding.input))
        throw Error('Panel binding input is connected');
      used.add(key);
    }
  }
  if (p.numberBindings !== undefined) {
    if (!p.panel || !Array.isArray(p.numberBindings) || p.numberBindings.length > 32)
      throw Error('Invalid slider bindings');
    const used = new Set((p.bindings ?? []).map((b) => b.node + ':' + b.input));
    for (const binding of p.numberBindings) {
      if (
        !binding ||
        typeof binding !== 'object' ||
        Array.isArray(binding) ||
        !keys(binding, ['slider', 'node', 'input']) ||
        typeof binding.slider !== 'string' ||
        typeof binding.node !== 'string' ||
        typeof binding.input !== 'string'
      )
        throw Error('Invalid slider binding');
      if (!p.panel.nodes.some((n) => n.id === binding.slider && n.kind === 'slider'))
        throw Error('Slider binding has no slider');
      const node = g.nodes.find((n) => n.id === binding.node);
      const input = node && specFor(node).inputs.find((i) => i.id === binding.input);
      if (!input || !['value', 'boolean', 'field'].includes(input.type))
        throw Error('Unsupported slider binding target');
      const key = binding.node + ':' + binding.input;
      if (used.has(key)) throw Error('Duplicate panel binding target');
      if (g.links.some((l) => l.to === binding.node && l.input === binding.input))
        throw Error('Panel binding input is connected');
      used.add(key);
    }
  }
  if (
    !draft &&
    !g.nodes.some(
      (n) => n.kind === (p.kind === 'sound' ? 'audioOut' : p.kind === 'photo' ? 'imageOut' : 'geometryOut')
    )
  )
    throw Error('Creative graph is missing its output');
  const expected = p.kind === 'sound' ? 'audioOut' : p.kind === 'photo' ? 'imageOut' : 'geometryOut';
  if (
    !draft &&
    g.nodes.some((n) => ['audioOut', 'imageOut', 'geometryOut'].includes(n.kind) && n.kind !== expected)
  )
    throw Error('Output does not match plugin category');
  return p;
}
export function validateCreative(v: unknown): CreativePackage {
  return validate(v);
}
export function parseCreativeDraft(raw: string): CreativePackage {
  if (new TextEncoder().encode(raw).length > 100000) throw Error('Plugin exceeds 100 KB');
  return validate(JSON.parse(raw), true);
}
export function parseCreative(raw: string) {
  if (new TextEncoder().encode(raw).length > 100000) throw Error('Plugin exceeds 100 KB');
  return validateCreative(JSON.parse(raw));
}
/** Comparison ignores JSON object-key order, but never changes array order. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') {
    const entries = Object.entries(value).sort(([a], [b]) => a.localeCompare(b));
    return '{' + entries.map(([key, item]) => JSON.stringify(key) + ':' + canonical(item)).join(',') + '}';
  }
  return JSON.stringify(value);
}

/** Do not let two different installed graphs claim the same identity. */
export async function assertCreativeIdentity(plugin: CreativePackage, ignoreItemId?: string) {
  for (const item of await localItems()) {
    if (
      item.id === ignoreItemId ||
      !item.installed ||
      !item.name.toLowerCase().endsWith('.a0x') ||
      item.file.size > 100000
    )
      continue;
    let existing: CreativePackage;
    try {
      existing = parseCreative(await item.file.text());
    } catch {
      continue;
    }
    if (
      existing.id === plugin.id &&
      existing.version === plugin.version &&
      canonical(existing) !== canonical(plugin)
    )
      throw Error(
        'A different installed plugin has this ID and version. Uninstall it or choose a new version.'
      );
  }
}
/** Install a validated graph without silently changing an existing ID/version. */
export async function installCreative(input: CreativePackage) {
  const plugin = validateCreative(input);
  const serialized = JSON.stringify(plugin, null, 2);
  if (new TextEncoder().encode(serialized).length > 100000) throw Error('Plugin exceeds 100 KB');
  await assertCreativeIdentity(plugin);
  for (const item of await localItems()) {
    if (!item.name.toLowerCase().endsWith('.a0x') || item.file.size > 100000) continue;
    let existing: CreativePackage;
    try {
      existing = parseCreative(await item.file.text());
    } catch {
      continue;
    }
    if (existing.id !== plugin.id || existing.version !== plugin.version) continue;
    // An installed version must not be silently replaced: projects identify it by ID/version.
    if (canonical(existing) !== canonical(plugin))
      throw Error('A different plugin with this ID and version already exists. Choose a new version.');
    if (!item.installed) await localWrite({ ...item, installed: true });
    await useCreativePlugins.getState().refresh();
    return;
  }
  const name = `${safeName(plugin.name)}-${safeName(plugin.version)}.a0x`;
  const file = new File([serialized], name, { type: 'application/json' });
  await localWrite({ id: uid(), name, type: file.type, file, installed: true });
  await useCreativePlugins.getState().refresh();
}
export function builtinCreative(kind: CreativeKind): CreativePackage {
  const config = {
    sound: [
      'alpha0_sound_bed',
      'Generative Sound Bed',
      'soundDesign',
      'Two oscillators with slow modulation and an editable timeline envelope.',
    ],
    photo: [
      'alpha0_photo_develop',
      'Photo Develop',
      'photoDevelop',
      'Brightness, contrast and saturation applied through an adjustable feathered oval mask.',
    ],
    vector: [
      'alpha0_vector_motion',
      'Vector Motion',
      'vectorMotion',
      'Noise-deformed, repeated and animated vector geometry.',
    ],
  } as const;
  const [id, name, which, description] = config[kind];
  return validateCreative({
    alpha0Creative: 1,
    id,
    name,
    author: 'Alpha0',
    version: '0.2.0',
    description,
    kind,
    graph: recipe(which, [], ''),
  });
}
type Store = { items: CreativePackage[]; loaded: boolean; refresh: () => Promise<void> };
let ticket = 0;
export const useCreativePlugins = create<Store>((set) => ({
  items: [],
  loaded: false,
  refresh: async () => {
    const current = ++ticket;
    const result: CreativePackage[] = [];
    try {
      for (const item of await localItems())
        if (item.installed && item.name.toLowerCase().endsWith('.a0x') && item.file.size <= 100000)
          try {
            result.push(parseCreative(await item.file.text()));
          } catch {
            /* other local packages */
          }
    } catch {
      /* missing storage means no installed plugins */
    }
    if (current === ticket) set({ items: result, loaded: true });
  },
}));
export function availableCreative(dep: { id: string; version: string } | undefined) {
  return (
    !dep || useCreativePlugins.getState().items.some((p) => p.id === dep.id && p.version === dep.version)
  );
}
