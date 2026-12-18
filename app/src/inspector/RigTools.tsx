import { useState } from 'react';
import { say } from '@/app/overlays';
import { run } from '@/commands/registry';
import { attachJoint, world } from '@/engine/compositor';
import { boneBranch, channel, distance, jointTracks } from '@/flat/rig';
import { val } from '@/model/interpolate';
import { rnd } from '@/model/math';
import type { Layer, Bone2, Point } from '@/model/types';
import { driven } from '@/nodes/runtime';
import { poseChannels } from '@/puppet/author';
import { writePose } from '@/puppet/edit';
import { moveRest } from '@/puppet/handles';
import { settings } from '@/puppet/session';
import { scene, setValue } from '@/state/access';
import { selectScene, useEditor } from '@/state/editor';
import { editLayer } from '@/state/history';
import {
  Action,
  Row,
  More,
  Switch,
  Note,
  Param,
  Stat,
  Scalar,
  Pick,
  editChannels,
  type Subject,
} from './Kit';
import s from './InspectorTools.module.css';

export function CustomChain() {
  const [count, setCount] = useState(4),
    [axis, orient] = useState('Right'),
    [extent, span] = useState(80);
  return (
    <More label="Custom chain" icon="GitBranch" detail="1–24 bones">
      <Scalar label="Segments" value={count} min={1} max={24} integer onChange={setCount} />
      <Pick label="Direction" value={axis} list={['Right', 'Left', 'Down', 'Up']} onChange={orient} />
      <Scalar label="Coverage" value={extent} min={10} max={200} unit="%" onChange={span} />
      <Row>
        <Action
          label={'Create ' + count + '-bone chain'}
          icon="Bone"
          onClick={() => run('rig-fit', `${count}:${axis}:${extent}`)}
        />
      </Row>
      <Note>Center the chain on the artwork. Choose the direction from root to tip.</Note>
    </More>
  );
}
type Joint = { layer: Layer; bone: Bone2 };
function Rest({ layer: l, bone: b }: Joint) {
  const f = useEditor((st) => st.ui.frame),
    linked = useEditor((st) => st.ui.puppet.linked);
  const length = distance(b.a, b.b),
    rad = Math.atan2(b.b[1] - b.a[1], b.b[0] - b.a[0]);
  function update(end: 'a' | 'b', target: Point) {
    editLayer((o) => {
      const bone = o.skeleton!.bones.find((t) => t.id === b.id)!;
      const valid = moveRest(
        o,
        bone,
        end,
        linked,
        (key) => !!driven(o, key, f, scene())
      )([target[0] - bone[end][0], target[1] - bone[end][1]]);
      if (!valid) say('Leave at least half a pixel between connected joints', 'Info');
    });
  }
  const tip = (len: number, radians: number) =>
    update('b', [b.a[0] + Math.cos(radians) * len, b.a[1] + Math.sin(radians) * len]);
  const pivot = b.pivot || b.a;
  const changePivot = (p?: Point) =>
    editLayer((o) => {
      const bone = o.skeleton!.bones.find((t) => t.id === b.id)!;
      if (p) bone.pivot = p;
      else delete bone.pivot;
    });
  return (
    <>
      <Note>Rest edits affect the whole animation. Turn and shift above are pose channels.</Note>
      <Switch label="Move connected endpoints" checked={linked} onChange={(v) => settings({ linked: v })} />
      <Scalar label="Root X" value={b.a[0]} unit="px" onChange={(x) => update('a', [x, b.a[1]])} />
      <Scalar label="Root Y" value={b.a[1]} unit="px" onChange={(y) => update('a', [b.a[0], y])} />
      <Scalar
        label="Rest length"
        min={0.5}
        max={1e5}
        value={length}
        unit="px"
        onChange={(v) => tip(v, rad)}
      />
      <Scalar
        label="Rest angle"
        value={(rad * 180) / Math.PI}
        min={-360}
        max={360}
        unit="°"
        onChange={(v) => tip(length, (v * Math.PI) / 180)}
      />
      <Scalar label="Pivot X" value={pivot[0]} unit="px" onChange={(x) => changePivot([x, pivot[1]])} />
      <Scalar label="Pivot Y" value={pivot[1]} unit="px" onChange={(y) => changePivot([pivot[0], y])} />
      <Row>
        <Action label="At root" onClick={() => changePivot()} />
        <Action
          label="Midpoint"
          onClick={() => changePivot([(b.a[0] + b.b[0]) / 2, (b.a[1] + b.b[1]) / 2])}
        />
        <Action label="At tip" onClick={() => changePivot([...b.b])} />
      </Row>
      <Stat title="Tip" value={b.b.map((a) => rnd(a, 1)).join(', ') + ' px'} />
      <Stat title="Rig" value={`${l.skeleton!.bones.length} bones`} />
    </>
  );
}
function Pose({ layer: l, bone: b }: Joint) {
  const bones = l.skeleton!.bones,
    branch = boneBranch(bones, b.id),
    others = bones.filter((t) => t.id !== b.id);
  const [source, pick] = useState('');
  const from = others.find((t) => t.id === source) ?? others[0];
  function keyed(all: boolean) {
    const keys = poseChannels(l, all ? branch : [b], false);
    editChannels(keys, (o) => {
      writePose(o, Object.fromEntries(keys.map((k) => [k, val(o, k)])), true);
      o.open = true;
      o.dopeClosed = false;
    });
  }
  function borrow(mirror: boolean) {
    if (!from) return;
    const keys = jointTracks(b),
      src = jointTracks(from);
    editChannels(keys, (o) =>
      writePose(o, Object.fromEntries(keys.map((k, i) => [k, val(o, src[i]) * (mirror && i < 2 ? -1 : 1)])))
    );
  }
  return (
    <>
      <Stat title="Branch" value={`${branch.length} ${branch.length === 1 ? 'bone' : 'bones'}`} />
      <Row>
        <Action label="Key joint" icon="DiamondPlus" onClick={() => keyed(false)} />
        <Action label="Key branch" disabled={branch.length === 1} onClick={() => keyed(true)} />
      </Row>
      <Row>
        <Action label="Reset joint" icon="RotateCcw" onClick={() => run('rig-reset', b.id)} />
        <Action
          label="Invert turn"
          onClick={() =>
            editChannels([channel(b)], (o) => writePose(o, { [channel(b)]: -val(o, channel(b)) }))
          }
        />
      </Row>
      {from && (
        <>
          <Pick label="Copy from" value={from.id} list={others.map((t) => [t.id, t.name])} onChange={pick} />
          <Row>
            <Action label="Match pose" onClick={() => borrow(false)} />
            <Action label="Mirror pose" onClick={() => borrow(true)} />
          </Row>
          <Note>Copy this frame’s local turn and shifts. Mirror reverses turn and X shift.</Note>
        </>
      )}
    </>
  );
}
export function BoneTools(props: Joint) {
  return (
    <>
      <More label="Joint & branch pose" icon="GitBranch">
        <Pose {...props} />
      </More>
      <More label="Rest geometry" icon="Bone">
        <Rest {...props} />
      </More>
    </>
  );
}
function Follow({ layer: l }: Subject) {
  const sc = useEditor(selectScene),
    frame = useEditor((st) => st.ui.frame),
    target = sc.layers.find((a) => a.id === l.target),
    parent = sc.layers.find((a) => a.id === l.parent),
    mode = l.constraint;
  const m = world(l, frame, sc);
  const reset = ['follow', 'followAngle', 'followX', 'followY', 'followScale'];
  return (
    <>
      <div className={s.readout}>
        <Stat title="World origin" value={`${rnd(m.e, 1)}, ${rnd(m.f, 1)} px`} />
        <Stat title="World angle" value={`${rnd((Math.atan2(m.b, m.a) * 180) / Math.PI, 1)}°`} />
      </div>
      {parent && !l.socket2 && (
        <Row>
          <Action
            label="Release in place"
            icon="Unlink"
            onClick={() =>
              editLayer((o) => {
                attachJoint(o);
              })
            }
          />
          <Action
            label="Clear offset"
            disabled={!l.offsetMatrix}
            onClick={() =>
              editLayer((o) => {
                delete o.offsetMatrix;
              })
            }
          />
        </Row>
      )}
      {mode && target ? (
        <>
          <Stat title={mode} value={target.name} />
          <Param l={l} k="follow" name="Mix" range={[0, 100]} unit="%" />
          {['Position', 'Look at', 'IK'].includes(mode) && (
            <>
              <Param l={l} k="followX" name="Offset X" unit="px" />
              <Param l={l} k="followY" name="Offset Y" unit="px" />
            </>
          )}
          {['Rotation', 'Look at', 'IK'].includes(mode) && (
            <Param l={l} k="followAngle" name="Angle" unit="°" />
          )}
          {mode === 'Scale' && <Param l={l} k="followScale" name="Size" range={[0, 250]} unit="%" />}
          {mode === 'IK' && (
            <>
              <Scalar
                label="Lower length"
                min={1}
                max={5000}
                value={l.ikLength || val(l, 'tip')}
                unit="px"
                onChange={(v) =>
                  editLayer((o) => {
                    o.ikLength = v;
                  })
                }
              />
              <Switch
                label="Flip IK bend"
                checked={!!l.flipIK}
                onChange={(v) =>
                  editLayer((o) => {
                    o.flipIK = v;
                  })
                }
              />
            </>
          )}
          <Row>
            <Action
              label="Reset tuning"
              icon="RotateCcw"
              onClick={() =>
                editChannels(reset, (o) => {
                  for (const k of reset)
                    if (o.props[k]) setValue(o, k, k === 'follow' || k === 'followScale' ? 100 : 0);
                })
              }
            />
            <Action
              label="Clear target"
              onClick={() =>
                editLayer((o) => {
                  delete o.target;
                  delete o.constraint;
                })
              }
            />
          </Row>
          <Note>
            Mix from the original transform at 0% to the constraint at 100%. Offsets are in parent space.
          </Note>
        </>
      ) : (
        <Note>Choose a constraint and target above to animate the mix and offsets.</Note>
      )}
    </>
  );
}
export function ParentTools({ layer: l }: Subject) {
  return (
    <More label="Constraint tuning" detail={l.constraint || 'World'} icon="Link">
      <Follow layer={l} />
    </More>
  );
}
export function PinTools({ layer, pin, index }: { layer: Layer; pin: Layer['pins'][number]; index: number }) {
  const set = (k: 'x' | 'y' | 'r', v: number) =>
    editLayer((o) => {
      const p = o.pins.find((a) => a.id === pin.id);
      if (p) p[k] = v;
    });
  return (
    <More label={`Pin ${index + 1} influence`} icon="Pin" detail={`${rnd(pin.r)} px`}>
      <Scalar label="Pin center X" value={pin.x} unit="px" onChange={(n) => set('x', n)} />
      <Scalar label="Pin center Y" value={pin.y} unit="px" onChange={(n) => set('y', n)} />
      <Scalar label="Pin radius" value={pin.r} unit="px" min={1} max={5000} onChange={(n) => set('r', n)} />
      <Row>
        <Action
          label="Reset displacement"
          disabled={layer.lock}
          onClick={() =>
            editChannels([pin.id + 'x', pin.id + 'y'], (o) => {
              setValue(o, pin.id + 'x', 0);
              setValue(o, pin.id + 'y', 0);
            })
          }
        />
      </Row>
    </More>
  );
}
