import { threads, type Topology } from './clothMesh';
interface Seam {
  a: number;
  b: number;
  c: number;
  u: number;
  v: number;
  w: number;
  distance: number;
  edge: number;
}
interface Vertex {
  x: number;
  y: number;
}
/** Each triangle owns its corners, but coincident corners solve together until
 * the cross-seam strain passes the breaking threshold. A tear releases welds,
 * not triangles: neither the area nor the per-corner texture UV is discarded. */
export function fracture(source: Topology, threshold: number) {
  const key = (a: number, b: number) => Math.min(a, b) * 100000 + Math.max(a, b);
  const rest = source.faces.map((i) => source.rest[i]),
    faces = rest.map((_, i) => i),
    fixed = new Set(faces.filter((i) => source.fixed.has(source.faces[i])));
  const links: Topology['links'] = [],
    weights = new Map(source.links.map(([a, b, k]) => [key(a, b), k]));
  const seams: Seam[] = [],
    neighbor = new Map<number, number[]>();
  const distance = (a: number, b: number) => Math.hypot(rest[a][0] - rest[b][0], rest[a][1] - rest[b][1]);
  for (let j = 0; j < faces.length; j += 3)
    for (let i = 0; i < 3; i++) {
      const a = j + i,
        b = j + ((i + 1) % 3),
        c = j + ((i + 2) % 3),
        id = key(source.faces[a], source.faces[b]);
      links.push([a, b, Math.max(0.02, weights.get(id) ?? 1)]);
      const pair = neighbor.get(id);
      if (!pair) {
        neighbor.set(id, [a, b, c]);
        continue;
      }
      let [u, v] = pair;
      const w = pair[2];
      if (source.faces[a] !== source.faces[u]) [u, v] = [v, u];
      seams.push({
        a,
        b,
        c,
        u,
        v,
        w,
        distance: Math.max(0.01, distance(c, w)),
        edge: Math.max(0.01, distance(a, b)),
      });
    }
  const topology: Topology = { ...source, rest, faces, fixed, links };
  const broken = new Uint8Array(seams.length),
    roots = new Int32Array(rest.length);
  let groups: number[][] = [];
  function weld() {
    for (let i = 0; i < roots.length; i++) roots[i] = i;
    function get(i: number) {
      while (roots[i] !== i) i = roots[i];
      return i;
    }
    for (let i = 0; i < seams.length; i++)
      if (!broken[i]) {
        const { a, b, u, v } = seams[i];
        roots[get(a)] = get(u);
        roots[get(b)] = get(v);
      }
    const byId: number[][] = [];
    for (let j = 0; j < roots.length; j++) {
      const k = (roots[j] = get(j));
      (byId[k] ??= []).push(j);
    }
    groups = byId.filter((a) => a.length > 1);
  }
  function stitch(p: Vertex[]) {
    for (const ids of groups) {
      let x = 0,
        y = 0;
      for (const i of ids) {
        x += p[i].x;
        y += p[i].y;
      }
      x /= ids.length;
      y /= ids.length;
      for (const i of ids) {
        p[i].x = x;
        p[i].y = y;
      }
    }
  }
  function stress(p: Vertex[]) {
    let high = threshold,
      at = -1;
    for (let i = 0; i < seams.length; i++) {
      if (broken[i]) continue;
      const { a, b, c, u, v, w, distance, edge } = seams[i];
      // Compare extension across the joint, not compression along a wrinkle.
      const dx = p[w].x - p[c].x,
        dy = p[w].y - p[c].y;
      const gapX = p[a].x - p[u].x + p[b].x - p[v].x,
        gapY = p[a].y - p[u].y + p[b].y - p[v].y;
      const tension =
        Math.sqrt(dx * dx + dy * dy) / distance - 1 + (Math.sqrt(gapX * gapX + gapY * gapY) / edge) * 0.5;
      if (tension > high) {
        high = tension;
        at = i;
      }
    }
    if (at >= 0) {
      broken[at] = 1;
      weld();
    }
  }
  function edges() {
    const unique = new Map<number, [number, number, number]>(),
      border = new Map<number, [number, number]>();
    for (const [i, j] of links) {
      const a = roots[i],
        b = roots[j],
        k = key(a, b);
      unique.set(k, [a, b, 1]);
      if (border.has(k)) border.delete(k);
      else border.set(k, [a, b]);
    }
    const rings: number[][] = [];
    const next = new Map<number, number[]>();
    for (const [a, b] of border.values()) {
      if (!next.has(a)) next.set(a, []);
      next.get(a)!.push(b);
    }
    for (const [id, queue] of next)
      while (queue.length) {
        const path = [id];
        let j = queue.pop();
        while (j !== undefined && j !== id) {
          path.push(j);
          j = next.get(j)?.pop();
        }
        if (path.length >= 3) rings.push(path);
      }
    return {
      lines: threads(rest, [...unique.values()]),
      outlines: rings,
      tears: broken.reduce((x, b) => x + b, 0),
    };
  }
  return { topology, weld, stitch, stress, broken, edges };
}
