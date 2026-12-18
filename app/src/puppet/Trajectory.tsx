import { paintOverlay } from '@/engine/compositor';
import { go } from '@/engine/transport';
import { selectScene, useEditor } from '@/state/editor';
import { distance } from '@/flat/rig';
import type { RigSession } from './options';
import { settings } from './session';
import { Check, Choice, Num, Row, Button, type RigProps } from './Fields';
import { sampleJoint } from './trail';
import s from './Panel.module.css';

export function Trajectory({ l, b }: RigProps) {
  const u = useEditor((st) => st.ui.puppet),
    sc = useEditor(selectScene),
    loop = l.skeleton?.loop;
  const rolling = useEditor((st) => st.playing);
  function update(change: Partial<RigSession>) {
    settings(change);
    paintOverlay();
  }
  const a = u.trail && loop && !rolling && sampleJoint(l, sc, b.id, loop.start, u.trailPoint),
    z = u.trail && loop && !rolling && sampleJoint(l, sc, b.id, loop.end, u.trailPoint);
  return (
    <div className={s.panel} data-trail-controls="">
      <Check label="Motion trails" on={u.trail} set={(trail) => update({ trail })} />
      {u.trail && (
        <>
          <Choice
            name="Track joint"
            value={u.trailPoint}
            items={['Start', 'Tip'] as const}
            set={(trailPoint) => update({ trailPoint })}
          />
          <Row label="Either side">
            <Num
              name="Frames on either side"
              n={u.trailSpan}
              min={1}
              max={24}
              whole
              set={(trailSpan) => update({ trailSpan, trailStep: Math.min(u.trailStep, trailSpan) })}
            />
            fr
          </Row>
          <Row label="Spacing">
            <Num
              name="Trail step"
              n={u.trailStep}
              min={1}
              max={Math.min(6, u.trailSpan)}
              whole
              set={(trailStep) => update({ trailStep })}
            />
            fr
          </Row>
          <div className={s.trailKey}>
            <span>Past</span>
            <span>Future</span>
            <span>Loop</span>
          </div>
          <p className={s.note}>
            Diamonds mark keys. Ctrl or ⌘-click a dot to visit its frame. Guides hide during playback.
          </p>
          {loop && a && z && (
            <>
              <div className={s.chip}>
                <span className={s.clip}>{b.name} · seam</span>
                <span data-seam-gap="">{distance(a.p, z.p).toFixed(1)} px</span>
              </div>
              <div className={s.actions}>
                <Button on={() => go(loop.start)}>In · {loop.start}</Button>
                <Button on={() => go(loop.end)}>Out · {loop.end}</Button>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
