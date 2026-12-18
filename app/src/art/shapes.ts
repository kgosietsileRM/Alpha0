import { bounds, line, mapPath, minus, scale } from '@/ink/curves';
import type { Path } from '@/ink/types';
import type { Point } from '@/model/types';
import { center } from './geometry';
export function normalize(paths: Path[]) {
  const box = bounds(paths),
    mid = center(box),
    d = Math.max(0.001, box[2], box[3]);
  return paths.map((p) => mapPath(p, (x) => scale(minus(x, mid), 1 / d)));
}
export function shapeOf(name: string) {
  const curve = (n: number, f: (t: number, i: number) => Point) =>
    Array.from({ length: n }, (_, j) => f((j * Math.PI * 2) / n, j));
  let pts: Point[];
  switch (name) {
    case 'Heart':
      pts = curve(80, (t) => [
        16 * Math.sin(t) ** 3,
        -13 * Math.cos(t) + 5 * Math.cos(2 * t) + 2 * Math.cos(3 * t) + Math.cos(4 * t),
      ]);
      break;
    case 'Arrow':
      pts = [
        [0, 2],
        [5, 2],
        [5, 0],
        [10, 4],
        [5, 8],
        [5, 6],
        [0, 6],
      ];
      break;
    case 'Leaf':
      pts = curve(56, (t) => [Math.cos(t), Math.sin(t) * Math.abs(Math.sin(t)) * 0.6]);
      break;
    case 'Drop':
      pts = curve(64, (t) => [0.76 * Math.sin(t) * (1 - 0.67 * Math.cos(t)), -1.35 * Math.cos(t)]);
      break;
    case 'Flower':
      pts = curve(96, (t) => {
        const r = 0.75 + 0.26 * Math.cos(7 * t);
        return [r * Math.sin(t), r * Math.cos(t)];
      });
      break;
    case 'Burst':
      pts = curve(24, (t, j) => {
        const r = j % 2 ? 0.62 : 1;
        return [r * Math.sin(t), r * Math.cos(t)];
      });
      break;
    case 'Speech':
      pts = [
        [1, 0],
        [9, 0],
        [10, 1],
        [10, 6],
        [9, 7],
        [5, 7],
        [2, 10],
        [2, 7],
        [1, 7],
        [0, 6],
        [0, 1],
      ];
      break;
    case 'Fish':
      pts = [
        [0, -4],
        [4, -1],
        [8, -4],
        [14, -3],
        [19, 0],
        [14, 3],
        [8, 4],
        [4, 1],
        [0, 4],
      ];
      break;
    case 'Moon':
      pts = curve(60, (_, i) => {
        const a = i <= 30 ? (i * Math.PI) / 30 : ((60 - i) * Math.PI) / 30;
        return [(i <= 30 ? -1 : -0.34) * Math.sin(a), Math.cos(a)];
      });
      break;
    default:
      pts = [
        [5, 0],
        [1, 6],
        [4, 6],
        [2, 12],
        [10, 4],
        [6, 4],
        [9, 0],
      ];
  }
  return normalize([line(pts, true)]);
}
