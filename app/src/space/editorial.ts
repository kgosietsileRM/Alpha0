import { foregroundPass, spaceItems } from '@/engine/compositor';
import { outputShot, shotEdges } from '@/engine/outputRange';
import { clamp, copy, pad, uid } from '@/model/math';
import type { Layer, Scene } from '@/model/types';
import { linkIssue, linked, withStageLinks, type RenderPass } from './stageLink';
import { frameOf, keyedCamera, sampleTimes, viewCamera, type Sample, type SavedAngle } from './angles';
import { stagePose } from './pose';

export interface Cut {
  a: number;
  b: number;
  id: string;
  name: string;
  source: 'Timeline' | 'Graph' | 'Default';
  color: string;
  locked: boolean;
}
export function resolvedPose(sc: Scene, frame: number) {
  const pass = foregroundPass(sc, frame, true),
    main = spaceItems(sc, frame, { output: true });
  return stagePose(sc, pass ? withStageLinks(pass.recipe, main) : main, frame);
}
export function readFraming(sc: Scene, frame: number) {
  return frameOf(sc, resolvedPose(sc, frame));
}
export function atFrame(cuts: Cut[], f: number) {
  return cuts.find((c) => f >= c.a && f < c.b)!;
}
export function cutList(sc: Scene) {
  const edges = shotEdges(sc);
  // A driven switch may evaluate anywhere in the shot. Do not show guessed
  // boundaries or write new times over graph drivers.
  if (!edges || edges.length > 96) return;
  const cuts: Cut[] = [];
  for (const f of [0, ...edges]) {
    const shot = outputShot(sc, f),
      id = shot?.id ?? '';
    if (cuts.at(-1)?.id === id) continue;
    const graph = id.includes(':'),
      source = graph ? 'Graph' : id ? 'Timeline' : 'Default';
    const layer = sc.layers.find((l) => l.id === id.split(':')[0]);
    if (cuts.length) cuts.at(-1)!.b = f;
    cuts.push({
      a: f,
      b: sc.n,
      id,
      name: shot?.name ?? 'Default camera',
      source,
      color: graph ? '#64cbb7' : layer?.color || '#8694af',
      locked: !!layer?.lock,
    });
  }
  return cuts;
}
/** Work with immutable, disposable scenes: the same draft goes to the
 * thumbnail, preview and final commit. Nothing touches the live document. */
function editNode(sc: Scene, group: string, node: string, values: Record<string, string | number>): Scene {
  return {
    ...sc,
    layers: sc.layers.map((l) =>
      l.id !== group || !l.nodeGraph
        ? l
        : {
            ...l,
            nodeGraph: {
              ...l.nodeGraph,
              nodes: l.nodeGraph.nodes.map((n) =>
                n.id === node ? { ...n, values: { ...n.values, ...values } } : n
              ),
            },
          }
    ),
  };
}
export function rollCut(sc: Scene, cuts: Cut[], right: number, target: number) {
  const left = cuts[right - 1],
    next = cuts[right];
  if (!left || !next) throw Error('Choose an interior cut');
  const edge = next.a,
    f = clamp(Math.round(target), left.a + 1, next.b - 1);
  if (edge === f) return sc;
  let changed = false;
  const layers = sc.layers.map((l) => {
    const finish = l.id === left.id && l.out === edge,
      start = l.id === next.id && l.in === edge;
    if (!finish && !start) return l;
    if (l.lock) throw Error(`Unlock ${l.name} before moving this cut.`);
    changed = true;
    return { ...l, in: start ? f : l.in, out: finish ? f : l.out };
  });
  let draft = { ...sc, layers };
  const a = foregroundPass(sc, edge - 1, true),
    b = foregroundPass(sc, edge, true);
  if (a && b && a.group.id === b.group.id && a.renderer.id === b.renderer.id) {
    const was = linked(a, 'camera'),
      now = linked(b, 'camera');
    if (was !== now) {
      if (a.group.lock) throw Error('Unlock the graph to move its camera switch.');
      const k = now ? 'cameraFrom' : 'cameraThrough';
      if (a.group.nodeGraph.links.some((w) => w.to === a.renderer.id && w.input === k))
        throw Error('Adjust the connected timing input in the graph.');
      draft = editNode(draft, a.group.id, a.renderer.id, { [k]: now ? f : f - 1 });
      changed = true;
    } else if (left.source === 'Graph' && next.source === 'Graph') {
      const atEdge = a.group.nodeGraph.nodes.filter(
        (n) => n.kind === 'cut3D' && !n.muted && Math.ceil(Number(n.values.cut)) === edge
      );
      if (atEdge.length !== 1 || a.group.lock) throw Error('Edit this switch in the graph.');
      draft = editNode(draft, a.group.id, atEdge[0].id, { cut: f });
      changed = true;
    }
  }
  if (!changed) throw Error('This cut follows a layer range. Trim its layer in the timeline.');
  const after = cutList(draft);
  if (
    !after ||
    after.length !== cuts.length ||
    cuts.some((cut, i) => after[i].id !== cut.id || after[i].a !== (i === right ? f : cut.a))
  )
    throw Error('Another shot would be exposed here. Adjust its layer in the timeline.');
  return draft;
}
/** Only extend an existing stage link when the two intervals meet. Never
 * accidentally replace a wired camera in an unselected gap. */
function takeWindow(sc: Scene, pass: RenderPass, a: number, b: number) {
  const { renderer, group } = pass,
    { stage, cameraFrom = 0, cameraThrough = -1 } = renderer.values;
  const uses = stage === 'Timeline rig' || stage === 'Timeline camera';
  const lo = Math.round(Number(cameraFrom)),
    hi = Number(cameraThrough) < 0 ? sc.n : Math.round(Number(cameraThrough)) + 1;
  if (uses && lo <= a && hi >= b) return sc;
  if (group.lock) throw Error('Unlock the graph to link its cameras.');
  if (
    group.nodeGraph.links.some(
      (w) => w.to === renderer.id && ['cameraFrom', 'cameraThrough'].includes(w.input)
    )
  )
    throw Error('Choose the camera interval on the graph first.');
  if (uses && (b < lo || hi < a))
    throw Error('This would leave a gap in a linked range. Extend the link in Render 3D first.');
  const first = uses ? Math.min(a, lo) : a,
    through = uses ? Math.max(b, hi) : b;
  return editNode(sc, group.id, renderer.id, {
    stage: stage === 'Timeline rig' || stage === 'Timeline lighting' ? 'Timeline rig' : 'Timeline camera',
    cameraFrom: first,
    cameraThrough: through >= sc.n ? -1 : through - 1,
  });
}
export function addTake(sc: Scene, take: Layer[]) {
  if (!take.length) throw Error('Add a camera first');
  const a = take[0].in,
    b = take.at(-1)!.out;
  let draft = sc;
  const pass = foregroundPass(sc, a, true);
  if (pass) {
    const reason = linkIssue(pass, 'camera', a);
    if (reason) throw Error(reason);
    draft = takeWindow(sc, pass, a, b);
  }
  draft = { ...draft, layers: [...take, ...draft.layers] };
  const edges = shotEdges(draft);
  if (!edges) throw Error('Adjust the driven shot switch in the graph first.');
  const checks = [a, b - 1, ...(edges || []).filter((f) => f > a && f < b)];
  const ids = new Set(take.map((l) => l.id));
  if (checks.length > 120 || checks.some((f) => !ids.has(outputShot(draft, f)?.id || '')))
    throw Error('Keep the new shot within one render pass.');
  return draft;
}
export function showView(sc: Scene, view: SavedAngle, f: number) {
  const layer = viewCamera(sc, view, view.name);
  // Unlike a real cut, preview can temporarily audition a view over a locked
  // or driven pass. Do not detach a single wire in the document.
  const pass = foregroundPass(sc, f, true);
  let draft = sc;
  if (pass && !linked(pass, 'camera')) {
    const group = pass.group,
      renderer = pass.renderer;
    draft = editNode(sc, group.id, renderer.id, {
      stage: linked(pass, 'lighting') ? 'Timeline rig' : 'Timeline camera',
      cameraFrom: 0,
      cameraThrough: -1,
    });
    const graph = draft.layers.find((t) => t.id === group.id)!.nodeGraph!;
    graph.links = graph.links.filter(
      (w) => !(w.to === renderer.id && ['cameraFrom', 'cameraThrough'].includes(w.input))
    );
  }
  return { ...draft, layers: [layer, ...draft.layers] };
}
export function splitShot(sc: Scene, cut: Cut, f: number) {
  if (f < cut.a || f >= cut.b || (f === cut.a && cut.source === 'Timeline'))
    throw Error('Place the playhead between the ends of the shot.');
  const source = sc.layers.find((t) => t.id === cut.id);
  if (source?.folder) throw Error('Record this graph member instead to keep its drivers intact.');
  if (!source) {
    const frame = readFraming(sc, f);
    return addTake(sc, [viewCamera(sc, frame, 'Still · ' + cut.name, f, cut.b)]);
  }
  const layer = {
    ...copy(source),
    id: uid(),
    in: f,
    out: cut.b,
    name: source.name + ' · B',
    lock: false,
    hidden: false,
    guide: false,
    solo: false,
  };
  delete layer.folder;
  return addTake(sc, [layer]);
}
/** Projection, aim, depth of field and shake are sampled *after* constraints.
 * Split at hard cuts; stepped sampling still includes both ends of every shot. */
export function recordPlan(sc: Scene, a: number, b: number, step: number) {
  if (a < 0 || a >= b || b > sc.n) throw Error('Check the first and last frames.');
  const segments = cutList(sc);
  if (!segments) throw Error('Use a fixed camera switch to record motion.');
  const plan = segments
    .filter((c) => c.a < b && c.b > a)
    .map((c) => {
      const lo = Math.max(a, c.a),
        out = Math.min(b, c.b);
      return { name: c.name, frames: sampleTimes(lo, out, step), out };
    });
  if (plan.reduce((sum, item) => sum + item.frames.length, 0) > 600)
    throw Error('Use a larger step or a shorter interval (600 samples maximum).');
  return plan;
}
export async function recordCamera(
  sc: Scene,
  a: number,
  b: number,
  step: number,
  progress: (n: number) => boolean
) {
  const plan = recordPlan(sc, a, b, step),
    take: Layer[] = [];
  const total = plan.reduce((n, item) => n + item.frames.length, 0);
  let done = 0,
    yieldAt = performance.now() + 18;
  for (const item of plan) {
    const samples: Sample[] = [];
    for (const f of item.frames) {
      if (performance.now() > yieldAt) {
        if (!progress(done / total)) return;
        await new Promise<void>((resolve) => setTimeout(resolve, 5));
        yieldAt = performance.now() + 18;
      }
      samples.push({ frame: f, shot: readFraming(sc, f) });
      done++;
    }
    take.push(keyedCamera(sc, 'Take ' + pad(take.length + 1) + ' · ' + item.name, samples, item.out));
  }
  if (progress(1)) return take;
}
