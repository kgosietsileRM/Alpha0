import { go } from '@/engine/transport';
import { readUI, useEditor } from '@/state/editor';
import { ordered, tracks } from '@/reel/timing';

/** Jump to the nearest previous or next edit boundary, clip edge, or marker. */
export function jumpCut(dir: number) {
  const { project } = useEditor.getState();
  const { scene, frame } = readUI();
  const current = project.scenes[scene];
  if (!current) return;
  const points = [
    0,
    current.n - 1,
    ...tracks(current).flatMap((track) =>
      ordered(current, track.id).flatMap((layer) => [layer.in, layer.out])
    ),
    ...current.markers.map((marker) => marker.f),
  ];
  go(
    dir > 0
      ? Math.min(current.n - 1, ...points.filter((point) => point > frame))
      : Math.max(0, ...points.filter((point) => point < frame))
  );
}
