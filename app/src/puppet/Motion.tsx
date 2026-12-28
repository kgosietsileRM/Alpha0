import { Trajectory } from './Trajectory';
import { maxBlend } from './time';
import { channel } from '@/flat/rig';
import { viewKey } from './types';
import type { ArcEdit } from './time';
import { useEffect, useRef, useState } from 'react';
import { run } from '@/commands/registry';
import { inputDialog } from '@/components/Fields';
import { LinkButton } from '@/components/controls';
import { renderScene } from '@/engine/compositor';
import { go, pause, play } from '@/engine/transport';
import { clamp, uid } from '@/model/math';
import { val } from '@/model/interpolate';
import { members } from '@/nodes/graph';
import { driven } from '@/nodes/runtime';
import { poseChannels } from './author';
import { selectScene, useEditor } from '@/state/editor';
import { editLayer } from '@/state/history';
import type { Layer } from '@/model/types';
import { poseTime, cleanArcs, applyArcs, rigMarkers } from './time';
import { captureValues } from './author';
import { writePose } from './edit';
import { settings } from './session';
import { Head, Button, Row, Num, Range, Choice, Check, type RigProps } from './Fields';
import s from './Panel.module.css';
import { Range as FormRange, Select } from '@/components/FormControls';

function Strip({ l }: { l: Layer }) {
  const sc = useEditor(selectScene),
    f = useEditor((st) => st.ui.frame),
    playing = useEditor((st) => st.playing);
  const [local, set] = useState(false),
    [rolling, toggle] = useState(false),
    [cursor, move] = useState(f),
    canvas = useRef<HTMLCanvasElement>(null);
  const all = new Set(
    Object.entries(l.props).flatMap(([k, t]) => (k.startsWith('j2_') ? t.keys.map((k) => k.f) : []))
  );
  const poses = [...all].filter((n) => n >= 0 && n < sc.n).sort((a, b) => a - b),
    weights = rigMarkers(l.skeleton).filter((n) => n >= 0 && n < sc.n);
  const current = local ? cursor : f;
  useEffect(() => {
    if (!rolling || !local) return;
    const start = performance.now();
    let a = 0;
    const step = () => {
      move((cursor + Math.floor(((performance.now() - start) * sc.fps) / 1000)) % sc.n);
      a = requestAnimationFrame(step);
    };
    step();
    return () => cancelAnimationFrame(a);
    // Cursor is the starting offset. Scrubbing stops the preview.
  }, [rolling, local, sc.fps, sc.n]);
  useEffect(() => {
    if (local && canvas.current) {
      const group = [
        l.id,
        ...members(sc, l.id).map((p) => p.id),
        ...sc.layers.filter((a) => a.parent === l.id && a.socket2).map((a) => a.id),
      ];
      renderScene(canvas.current, sc, cursor, { only: group, proof: true });
    }
  }, [sc, cursor, l, local]);
  const change = (n: number) => {
    toggle(false);
    if (local) move(n);
    else {
      pause();
      go(n);
    }
  };
  const max = Math.max(1, sc.n - 1),
    steps = [...new Set([...poses, ...weights])].sort((a, b) => a - b);
  return (
    <div className={s.panel} data-pose-strip="">
      <Head icon="Timer" meta={`Frame ${current}`}>
        Pose strip
      </Head>
      <Choice
        name="Rig transport"
        items={['Scene', 'Rig only'] as const}
        value={local ? 'Rig only' : 'Scene'}
        set={(v) => {
          pause();
          set(v === 'Rig only');
          move(f);
          toggle(false);
        }}
      />
      {local && (
        <canvas
          data-rig-monitor=""
          className={s.proof}
          ref={canvas}
          width={420}
          height={Math.min(1024, Math.round((420 * sc.h) / sc.w))}
        />
      )}
      <div
        className={s.strip}
        onClick={(e) => {
          if (e.target !== e.currentTarget) return;
          const box = e.currentTarget.getBoundingClientRect();
          change(Math.round(max * clamp((e.clientX - box.left) / box.width, 0, 1)));
        }}
      >
        {[poses, weights].map((keys, i) =>
          keys.map((n) => (
            <button
              aria-label={`${i ? 'Weight' : 'Pose'} at frame ${n}`}
              key={i + '-' + n}
              data-weight={!!i}
              style={{ left: (n * 100) / max + '%' }}
              onClick={() => change(n)}
            />
          ))
        )}
        <i style={{ left: (current * 100) / max + '%' }} />
      </div>
      <div className={s.chip}>
        <span style={{ color: '#89d4be' }}>{poses.length} pose frames</span>
        <span style={{ color: '#c6a4ff' }}>{weights.length} weights</span>
        <span>{sc.fps} fps</span>
      </div>
      <div className={s.actions}>
        <Button
          title="Previous pose"
          icon="ChevronLeft"
          on={() => change(steps.filter((n) => n < current).at(-1) ?? 0)}
        />
        <Button
          hot
          icon={(local ? rolling : playing) ? 'Pause' : 'Play'}
          on={() => (local ? toggle(!rolling) : play())}
        >
          {(local ? rolling : playing) ? 'Pause' : 'Play'}
        </Button>
        <Button
          title="Next pose"
          icon="ChevronRight"
          on={() => change(steps.find((n) => n > current) ?? max)}
        />
      </div>
      {local && (
        <>
          <FormRange
            className={s.fieldRange}
            ariaLabel="Rig-only frame"
            min={0}
            max={sc.n - 1}
            value={cursor}
            onChange={change}
          />
          <Button
            on={() => {
              toggle(false);
              set(false);
              go(cursor);
            }}
          >
            Edit frame {cursor} in scene
          </Button>
        </>
      )}
    </div>
  );
}
function ArcProof({ l, edits }: { l: Layer; edits: ArcEdit[] }) {
  const sc = useEditor(selectScene),
    current = useEditor((st) => st.ui.frame);
  const [mode, set] = useState<'Before' | 'After'>('After');
  const canvas = useRef<HTMLCanvasElement>(null);
  const at = edits.some((t) => t.f === current) ? current : edits[0]?.f;
  useEffect(() => {
    if (!canvas.current || at === undefined) return;
    let view = sc;
    if (mode === 'After') {
      // The comparison scene owns only the affected rotation keys. No preview
      // state is ever installed in the project, monitor cache or export job.
      const temp = { ...l, props: { ...l.props } };
      for (const b of new Set(edits.map((t) => t.bone))) {
        const k = `j2_${b}_turn`,
          track = l.props[k];
        temp.props[k] = { ...track, keys: track.keys.map((t) => ({ ...t })) };
      }
      applyArcs(temp, edits);
      view = { ...sc, layers: sc.layers.map((a) => (a.id === l.id ? temp : a)) };
    }
    const only = [
      l.id,
      ...members(sc, l.id).map((a) => a.id),
      ...sc.layers.filter((a) => a.parent === l.id && a.socket2).map((a) => a.id),
    ];
    renderScene(canvas.current, view, at, { only, proof: true });
  }, [edits, l, mode, at, sc]);
  return (
    <>
      <Choice name="Compare Clean Up" items={['Before', 'After'] as const} value={mode} set={set} />
      <canvas
        data-arc-monitor=""
        aria-label={`Clean Up · ${mode}, frame ${at}`}
        width={420}
        height={Math.min(1024, Math.round((420 * sc.h) / sc.w))}
        ref={canvas}
        className={s.proof}
      />
      <span className={s.meta}>Frame {at} · preview only</span>
    </>
  );
}
function ArcPanel({ l, b }: RigProps) {
  const sc = useEditor(selectScene);
  const [start, first] = useState(sc.work[0]),
    [end, last] = useState(sc.work[1] - 1),
    [gain, set] = useState(0.22),
    [stack, build] = useState(false),
    [one, toggle] = useState(false);
  const report = cleanArcs(l, [start, end], gain, stack, one ? b.id : undefined).filter(
    (e) => !driven(l, channel(l.skeleton!.bones.find((b) => b.id === e.bone)!), e.f, sc)
  );
  const [compare, preview] = useState(false);
  const [previous, remember] = useState<typeof report>([]);
  return (
    <div className={s.panel}>
      <Head icon="Activity" meta={`${report.length} changes`}>
        Clean Up
      </Head>
      <p className={s.note}>
        Push interior pose angles further along their arcs. Holds and joint limits are respected.
      </p>
      <Row label="Range">
        <Num name="Clean Up start" whole min={0} max={end} n={start} set={first} />
        <Num name="Clean Up end" whole min={start} max={sc.n - 1} n={end} set={last} />
      </Row>
      <Range name="Arc strength" label="Strength" n={gain} set={set} />
      <Choice
        name="Clean Up source"
        value={stack ? 'Last pass' : 'Original'}
        items={['Original', 'Last pass'] as const}
        set={(v) => build(v === 'Last pass')}
      />
      <Check label="Active joint only" on={one} set={toggle} />
      {!report.length && !previous.length && (
        <div className={s.note}>No adjustments here. Try three non-linear rotation keys.</div>
      )}
      {report.length > 0 && (
        <>
          <Check label="Preview on rig" on={compare} set={preview} />
          {compare && <ArcProof l={l} edits={report} />}
        </>
      )}
      {report.length > 0 && (
        <div className={s.list} data-arc-preview="">
          {report.slice(0, 500).map((e) => (
            <Button key={e.bone + '-' + e.f} on={() => go(e.f)}>
              <span className={s.clip}>
                {e.f} · {e.name}
              </span>
              {+e.from.toFixed(2)}° → {+e.to.toFixed(2)}°
            </Button>
          ))}
        </div>
      )}
      <Button
        hot
        disabled={!report.length}
        on={() =>
          editLayer((a) => {
            applyArcs(a, report);
            remember(report);
          })
        }
      >
        Apply Clean Up
      </Button>
      {previous.length > 0 && (
        <details className={s.details}>
          <summary>Last report · {previous.length} changes</summary>
          <div className={s.list}>
            {previous.slice(0, 500).map((e) => (
              <span key={e.name + e.bone + e.f}>
                {e.name}, frame {e.f} · {e.from}° → {e.to}°
              </span>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
export function Motion({ l, b }: RigProps) {
  const sc = useEditor(selectScene),
    ui = useEditor((st) => st.ui),
    u = ui.puppet,
    r = l.skeleton!,
    f = poseTime(r.loop, ui.frame);
  const selected = u.selection ?? [],
    scope = new Set(
      poseChannels(
        l,
        r.bones.filter((a) => a.id === b.id || selected.includes(a.id)),
        false
      )
    ),
    canEdit = (k: string) => k.startsWith('j2_') && !driven(l, k, ui.frame, sc),
    keys = Object.entries(l.props)
      .filter(([k]) => canEdit(k))
      .flatMap(([, t]) => t.keys.filter((k) => k.f === f));
  const change = (key: 'start' | 'end' | 'pause' | 'cycles' | 'blend', n: number) =>
    editLayer((o) => {
      const loop = o.skeleton!.loop!;
      loop[key] = n;
      if (loop.blend) loop.blend = Math.min(maxBlend(loop), loop.blend);
    });
  const transitions = Object.entries(l.props)
    .filter(([k]) => scope.has(k) && canEdit(k) && /_(turn|x|y|trim|gain)$/.test(k))
    .map(([name, t]) => ({ name, key: t.keys.find((q) => q.f === f) }))
    .filter((t) => t.key && t.key.e !== 'Hold');
  const capture = () =>
    inputDialog('Capture pose', 'Pose name', 'Pose ' + ((r.poses?.length ?? 0) + 1), (v) =>
      editLayer((a) => {
        (a.skeleton!.poses ??= []).push({
          name: v.trim().slice(0, 48) || 'Pose',
          id: uid(),
          values: captureValues(a, (k) => val(a, k)),
        });
      })
    );
  return (
    <div className={s.section}>
      <Strip l={l} />
      <Trajectory l={l} b={b} />
      <div className={s.actions}>
        <Button hot icon="DiamondPlus" on={() => run('rig-key')}>
          Key pose
        </Button>
        <Button on={() => run('rig-key', 'selected')}>Key selected</Button>
      </div>
      {r.magnets?.some((m) => m.bone === b.id || selected.includes(m.bone)) && (
        <Button on={() => run('rig-key', 'contacts')}>Key selected contacts</Button>
      )}
      <Check label="Hold new keys" on={u.hold} set={(hold) => settings({ hold })} />
      {keys.length > 0 && (
        <Button
          on={() =>
            editLayer((a) => {
              const targets = Object.entries(a.props)
                .filter(([k]) => scope.has(k) && canEdit(k))
                .filter(([k]) => k !== viewKey && !k.endsWith('_on'))
                .flatMap(([, t]) => t.keys.filter((q) => q.f === f));
              const hold = targets.some((t) => t.e !== 'Hold');
              for (const key of targets) {
                key.e = hold ? 'Hold' : 'Linear';
                delete key.b;
              }
            })
          }
          disabled={![...scope].some((k) => l.props[k]?.keys.some((q) => q.f === f) && canEdit(k))}
        >
          Toggle hold · selected
        </Button>
      )}
      {transitions.length > 0 && (
        <Row label="Ease out">
          <Select
            className={s.fieldSelect}
            ariaLabel="Selected pose transition"
            disabled={l.lock}
            value=""
            onChange={(ease) => {
              if (!ease) return;
              editLayer((a) => {
                for (const { name } of transitions) {
                  const q = a.props[name].keys.find((t) => t.f === f);
                  if (q && q.e !== 'Hold') {
                    q.e = ease;
                    delete q.b;
                  }
                }
              });
            }}
            options={[
              {
                value: '',
                label:
                  new Set(transitions.map((t) => t.key?.e)).size === 1
                    ? `${transitions[0].key!.b ? 'Custom' : transitions[0].key!.e} · ${transitions.length}`
                    : `Mixed · ${transitions.length} keys`,
                disabled: true,
              },
              ...['Linear', 'Ease In', 'Ease Out', 'Ease In Out', 'Spring', 'Bounce'].map((t) => ({
                value: t,
                label: t,
              })),
            ]}
          />
        </Row>
      )}
      <details className={s.details}>
        <summary>Selection · {new Set([...selected, b.id]).size} bones</summary>
        <div className={s.list}>
          {r.bones.map((t) => (
            <Check
              key={t.id}
              label={t.name}
              disabled={t === b}
              on={t === b || selected.includes(t.id)}
              set={(on) =>
                settings({ selection: on ? [...selected, t.id] : selected.filter((id) => t.id !== id) })
              }
            />
          ))}
        </div>
      </details>
      {!!keys.length && (
        <div className={s.actions}>
          <Button
            on={() =>
              editLayer((a) => {
                for (const [k, t] of Object.entries(a.props))
                  if (canEdit(k))
                    for (const p of t.keys)
                      if (p.f === f) {
                        p.e =
                          k !== viewKey && !k.endsWith('_on') && keys.every((t) => t.e === 'Hold')
                            ? 'Linear'
                            : 'Hold';
                        delete p.b;
                      }
              })
            }
          >
            {keys.every((t) => t.e === 'Hold') ? 'Interpolate' : 'Hold'} pose
          </Button>
          <Button
            on={() =>
              editLayer((a) => {
                for (const [k, t] of Object.entries(a.props))
                  if (canEdit(k)) {
                    if (t.keys.length === 1 && t.keys[0].f === f) t.v = t.keys[0].v;
                    t.keys = t.keys.filter((x) => x.f !== f);
                  }
              })
            }
          >
            Delete pose
          </Button>
        </div>
      )}
      <div className={s.panel}>
        <Check
          label="Loop pose range"
          on={!!r.loop}
          set={(on) =>
            editLayer((a) => {
              a.skeleton!.loop = on
                ? { start: sc.work[0], end: sc.work[1] - 1, cycles: 2, pause: 0 }
                : undefined;
            })
          }
        />
        {r.loop && (
          <>
            <Row label="In / out">
              <Num
                name="Loop start"
                whole
                n={r.loop.start}
                min={0}
                max={r.loop.end}
                set={(v) => change('start', v)}
              />
              <Num
                name="Loop end"
                whole
                min={r.loop.start}
                max={sc.n - 1}
                n={r.loop.end}
                set={(v) => change('end', v)}
              />
            </Row>
            <Row label="Cycles">
              <Num
                name="Pose cycles"
                whole
                min={1}
                max={1000}
                n={r.loop.cycles}
                set={(n) => change('cycles', n)}
              />
            </Row>
            <Row label="Pause">
              <Num
                name="Pause frames"
                whole
                min={0}
                max={sc.n}
                n={r.loop.pause}
                set={(n) => change('pause', n)}
              />
              fr
            </Row>
            <Row label="Ease seam">
              <Num
                name="Loop blend frames"
                n={r.loop.blend ?? 0}
                min={0}
                max={maxBlend(r.loop)}
                whole
                set={(n) => change('blend', n)}
              />
              fr
            </Row>
            <p className={s.note}>
              {r.loop.blend
                ? `From frame ${r.loop.end - r.loop.blend}, joints and IK targets ease back to the first pose. Original keys stay intact.`
                : 'Set a blend to close the loop. Holds and wired channels keep their own timing.'}
            </p>
            <span className={s.good}>Editing source frame {f} · end held after the last cycle.</span>
          </>
        )}
      </div>
      <Head icon="Boxes" meta={r.poses?.length ?? 0}>
        Pose library
      </Head>
      <Button disabled={(r.poses?.length ?? 0) >= 128} icon="Plus" on={capture}>
        Capture pose
      </Button>
      {r.poses?.map((t) => (
        <div key={t.id} className={s.row}>
          <Button on={() => editLayer((a) => writePose(a, t.values))}>
            <span className={s.clip}>{t.name}</span>
          </Button>
          <Button
            title={'Delete ' + t.name}
            icon="Trash2"
            on={() =>
              editLayer((a) => {
                a.skeleton!.poses = a.skeleton!.poses!.filter((p) => p.id !== t.id);
              })
            }
          />
        </div>
      ))}
      <ArcPanel l={l} b={b} />
      <LinkButton act="rig-tracks" icon="ChartGantt">
        Show rig tracks
      </LinkButton>
    </div>
  );
}
