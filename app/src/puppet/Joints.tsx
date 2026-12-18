import { go } from '@/engine/transport';
import { driven } from '@/nodes/runtime';
import { useState } from 'react';
import { Property } from '@/components/PropertyFields';
import { run } from '@/commands/registry';
import { Icon, cmd } from '@/components/controls';
import { paintPreview, world } from '@/engine/compositor';
import { solveAt, toLocal, isDriven } from './performance';
import { selectedBone, distance, unapply } from '@/flat/rig';
import { val } from '@/model/interpolate';
import { prop } from '@/model/tracks';
import { selectScene, useEditor, patchUI, readUI } from '@/state/editor';
import { editLayer } from '@/state/history';
import { setValue } from '@/state/access';
import { createMagnet, installMagnet, forgetMagnet, snapHome } from './author';
import { tipGoal, lineage } from './kinematics';
import { assignGoal, writePose } from './edit';
import { magnetKey, offsetKey, type Magnet } from './types';
import { contactAt, poseTime, fitContact } from './time';
import { settings } from './session';
import type { Page } from './options';
import type { Bone2, Layer } from '@/model/types';
import { Button, Head, Check, Row, Num, Pair, Choice, Pick, type RigProps } from './Fields';
import s from './Panel.module.css';
export function Templates() {
  return (
    <>
      <Head>Fit a skeleton</Head>
      <div className={s.presets}>
        {(['Humanoid', 'Chain', 'Mechanism'] as const).map((name, i) => (
          <button key={name} {...cmd('rig-enable', name)}>
            <Icon name={['PersonStanding', 'GitBranch', 'Waypoints'][i]} size={18} />
            {name}
          </button>
        ))}
      </div>
    </>
  );
}
export function RigTabs({ l }: { l: Layer }) {
  const u = useEditor((st) => st.ui.puppet);
  const pages: Page[] = ['Joints', 'Magnets', 'Skin', 'Parts', 'Face', 'Motion'];
  return (
    <div className={s.tabs} role="group" aria-label="Rig sections">
      {pages.map((p, i) => (
        <button
          key={p}
          data-rig-page={p}
          aria-pressed={u.page === p}
          onClick={() => {
            if (p === u.page) return;
            if (p === 'Skin' && !l.skeleton!.skin)
              editLayer((a) => {
                a.skeleton!.skin = true;
              });
            const tool =
              p === 'Skin'
                ? 'weights'
                : p === 'Magnets' && l.skeleton!.bones.some((b) => b.parent)
                  ? 'reach'
                  : 'pose';
            patchUI({
              tool: 'select',
              rigTool: tool,
              puppet: { ...u, draft: undefined, factor: undefined, page: p, pivot: undefined },
            });
            paintPreview(true);
          }}
        >
          <Icon name={['Bone', 'Magnet', 'Blend', 'Layers', 'ScanFace', 'Activity'][i]} size={12} />
          {p}
        </button>
      ))}
    </div>
  );
}
export function JointRules({ l, b }: RigProps) {
  const sc = useEditor(selectScene),
    ui = useEditor((st) => st.ui),
    wired = isDriven(l, b, sc, ui.frame);
  const edit = (fn: (t: Bone2, l: Layer) => void) => editLayer((a) => fn(selectedBone(a, b.id)!, a));
  const limits = b.limits ?? [-180, 180],
    at = solveAt(l, sc, ui.frame).find((t) => t.bone.id === b.id);
  return (
    <div className={s.section}>
      <Head icon="Waypoints" meta={at ? `${+at.angle.toFixed(2)}° solved` : undefined}>
        Joint rules
      </Head>
      <Check
        label="Angle limits"
        on={!!b.limits}
        set={(on) =>
          edit((t) => {
            t.limits = on ? [-180, 180] : undefined;
          })
        }
      />
      {b.limits && (
        <Row label="Min / max">
          <Num
            name="Minimum angle"
            min={-3600}
            max={limits[1]}
            n={limits[0]}
            set={(v) =>
              edit((t) => {
                t.limits![0] = v;
              })
            }
          />
          <Num
            name="Maximum angle"
            min={limits[0]}
            max={3600}
            n={limits[1]}
            set={(v) =>
              edit((t) => {
                t.limits![1] = v;
              })
            }
          />
        </Row>
      )}
      <Row label="Driver">
        <Pick
          name="Joint driver"
          items={['Protect', 'Offset'] as const}
          value={b.driver ?? 'Protect'}
          set={(v) =>
            edit((t, o) => {
              t.driver = v;
              if (v === 'Offset') prop(o, offsetKey(t)).label = t.name + ' · Offset';
            })
          }
        />
      </Row>
      {b.driver === 'Offset' && (
        <>
          <Property layer={l} channel={offsetKey(b)} label="Offset" unit="°" />
          <Button icon="RotateCcw" on={() => editLayer((o) => setValue(o, offsetKey(b), 0))}>
            Reset offset
          </Button>
        </>
      )}
      {wired && (
        <p className={s.good}>
          Graph connected · {b.driver === 'Offset' ? 'drag to add a correction.' : 'turn is protected.'}
        </p>
      )}
      <Row label="Swing">
        <Pick
          name="Rotation swing"
          items={['Hard', 'Soft'] as const}
          value={b.swing ?? 'Hard'}
          set={(v) =>
            edit((t) => {
              t.swing = v;
              if (v === 'Soft' && t.softness == null) t.softness = 0.5;
            })
          }
        />
      </Row>
      <Row label="Softness">
        <Num
          min={0}
          max={1}
          step={0.05}
          name="Joint softness"
          n={b.softness ?? 0}
          set={(n) =>
            edit((t) => {
              t.softness = n;
            })
          }
        />
        <span className={s.meta}>0 – 1</span>
      </Row>
      <details className={s.details}>
        <summary>Pivot, centre & rest joints</summary>
        <div className={s.section}>
          <Pair
            label="Pivot"
            p={b.pivot ?? b.a}
            set={(n) =>
              edit((t) => {
                t.pivot = n;
              })
            }
          />
          <Pair
            label="Centre"
            p={b.centre ?? [(b.a[0] + b.b[0]) / 2, (b.a[1] + b.b[1]) / 2]}
            set={(n) =>
              edit((t) => {
                t.centre = n;
              })
            }
          />
          <div className={s.actions}>
            {(['pivot', 'centre'] as const).map((k) => (
              <Button
                key={k}
                icon="Crosshair"
                hot={ui.puppet.pivot === k}
                on={() => settings({ pivot: ui.puppet.pivot === k ? undefined : k })}
              >
                Set {k}
              </Button>
            ))}
          </div>
          {ui.puppet.pivot && <div className={s.good}>Click the artwork to place the {ui.puppet.pivot}.</div>}
          <Button
            on={() =>
              edit((t) => {
                delete t.pivot;
                delete t.centre;
              })
            }
          >
            Restore joint pivot
          </Button>
          <Pair
            label="Start"
            p={b.a}
            set={(n) =>
              edit((t) => {
                t.a = n;
              })
            }
          />
          <Pair
            label="End"
            p={b.b}
            set={(n) =>
              edit((t) => {
                t.b = n;
              })
            }
          />
          <p className={s.note}>
            Hard swing turns around the pivot. Soft swing shifts the pivot toward the centre. Rest edits may
            require rebinding your mesh.
          </p>
        </div>
      </details>
    </div>
  );
}
export function MagnetPanel({ l, b }: RigProps) {
  const r = l.skeleton!,
    sc = useEditor(selectScene),
    f = useEditor((st) => st.ui.frame),
    [snap, report] = useState<ReturnType<typeof snapHome>>();
  const p = r.bones.find((t) => t.id === b.parent),
    joints = solveAt(l, sc, f),
    tip = joints.find((t) => t.bone.id === b.id);
  const add = (kind: Magnet['kind']) => {
    if (!tip || !p) return;
    editLayer((a) => {
      const t = selectedBone(a, b.id)!,
        m = createMagnet(a.skeleton!, t, kind, kind === 'Tip' ? tip.b : p.b);
      if (kind === 'Tip') m.bend = readUI().bendSide;
      installMagnet(a, m);
    });
  };
  return (
    <div className={s.section}>
      {!p && (
        <>
          <p className={s.note}>
            Choose a child bone. An IK target controls its end joint. A weld holds its start in its parent.
          </p>
          {r.bones.find((t) => t.parent === b.id) && (
            <Button on={() => run('rig-pick', r.bones.find((t) => t.parent === b.id)!.id)}>
              Select first child
            </Button>
          )}
        </>
      )}
      {p &&
        (['Tip', 'Weld'] as const).map((kind) => {
          const m = r.magnets?.find((m) => m.kind === kind && m.bone === b.id);
          return m ? (
            <Contact key={m.id} l={l} b={b} m={m} />
          ) : (
            <Button
              key={kind}
              icon={kind === 'Tip' ? 'Target' : 'Magnet'}
              hot={kind === 'Tip'}
              disabled={(r.magnets?.length ?? 0) >= 32}
              on={() => add(kind)}
            >
              {kind === 'Tip' ? 'Add IK effector' : 'Add parent weld'}
            </Button>
          );
        })}
      <Head icon="Magnet" meta={`${r.magnets?.length ?? 0} / 32`}>
        Contacts
      </Head>
      <div className={s.list}>
        {r.magnets?.map((m) => (
          <Button key={m.id} hot={b.id === m.bone} on={() => run('rig-pick', m.bone)}>
            <span className={s.clip}>{r.bones.find((t) => t.id === m.bone)?.name}</span>
            <span className={s.meta}>
              {m.kind} · {m.locked ? 'Locked' : m.span ? `${m.span.start}–${m.span.end}` : m.mode}
            </span>
          </Button>
        ))}
      </div>
      <Button
        icon="Link"
        on={() =>
          editLayer((a) => {
            report(
              snapHome(
                a.skeleton!,
                (k) => val(a, k),
                (k, n) => setValue(a, k, n),
                (k) => !!driven(a, k, f, sc)
              )
            );
          })
        }
      >
        Snap children home
      </Button>
      {snap && (
        <div className={s.panel}>
          <Head>
            {snap.moved.length} moved · {snap.skipped.length} skipped
          </Head>
          <div className={s.list}>
            {snap.moved.map((t) => (
              <span key={t} className={s.good}>
                {t}
              </span>
            ))}
            {snap.skipped.map((t) => (
              <span key={t} className={s.note}>
                {t}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
function Contact({ l, b, m }: RigProps & { m: Magnet }) {
  const sc = useEditor(selectScene),
    f = useEditor((st) => st.ui.frame),
    r = l.skeleton!,
    joints = solveAt(l, sc, f),
    tip = joints.find((t) => t.bone.id === b.id);
  const edit = (fn: (t: Magnet, l: Layer) => void) =>
    editLayer((o) =>
      fn(
        o.skeleton!.magnets!.find((t) => t.id === m.id)!,
        o
      )
    );
  const k = (axis: Parameters<typeof magnetKey>[1]) => magnetKey(m, axis);
  const goal = tipGoal(
    m,
    (key) => val(l, key, f, sc),
    { sceneToRig: (p) => toLocal(world(l, f, sc).inverse(), p) },
    joints.find((t) => t.bone.id === m.follow)
  );
  const active = val(l, k('on'), f, sc) >= 0.5,
    at = poseTime(r.loop, f),
    gain = contactAt(m, at);
  const isTip = m.kind === 'Tip',
    chain = lineage(r, b.id),
    error = tip ? distance(isTip ? tip.b : tip.a, goal) : 0;
  const targetWired = !!(driven(l, k('x'), f, sc) || driven(l, k('y'), f, sc));
  // Offer the middle of the fully engaged interval (not the landing or
  // release ramp). A contact can sit outside the scene or its pose loop.
  const landing = m.span && Math.max(0, m.span.start + (m.span.attack ?? 0));
  const lift = m.span && Math.min(sc.n - 1, r.loop?.end ?? Infinity, m.span.end - m.span.release);
  const visit =
    landing !== undefined && lift !== undefined && landing <= lift
      ? Math.floor((landing + lift) / 2)
      : undefined;
  const plantHere = () => {
    if (!tip || m.free || m.locked || targetWired) return;
    const p = toLocal(world(l, f, sc), tip.b);
    if (!p.every(Number.isFinite)) return;
    edit((t) => {
      t.plant = p;
      t.span ??= {
        start: at,
        end: Math.max(at, Math.min(at + Math.round(sc.fps) - 1, r.loop?.end ?? sc.n - 1)),
        release: 0,
      };
    });
  };
  const changeSpace = (space: Magnet['space'], follow?: string) =>
    edit((t, o) => {
      t.space = space;
      t.follow = follow;
      assignGoal(o, t, joints, goal);
    });
  return (
    <div className={s.panel}>
      <Head
        icon={isTip ? 'Target' : 'Magnet'}
        meta={m.locked ? 'Locked' : m.free ? 'Free' : !gain || !active ? 'Off' : `${error.toFixed(1)} px gap`}
      >
        {isTip ? 'IK effector' : 'Parent weld'}
      </Head>
      <div className={s.actions}>
        <Check
          label="Enabled"
          on={active}
          set={(v) =>
            edit((t, o) => {
              t.enabled = v;
              setValue(o, k('on'), +v);
              const a = o.props[k('on')].keys.find((t) => t.f === at);
              if (a) a.e = 'Hold';
            })
          }
        />
        <Check
          label="Locked"
          on={m.locked}
          set={(v) =>
            edit((t) => {
              t.locked = v;
            })
          }
        />
      </div>
      {isTip && (
        <>
          {m.span &&
            gain < 1 &&
            (visit !== undefined ? (
              <Button icon="Crosshair" on={() => go(visit)}>
                Go to full contact · {visit}
              </Button>
            ) : (
              <p className={s.note}>Contact falls outside playback. Check the bar and loop range.</p>
            ))}
          {m.plant ? (
            <>
              <div className={s.chip}>
                <span className={s.good}>Scene plant</span>
                <span>{m.span ? `${m.span.start}–${m.span.end}` : 'Always'}</span>
              </div>
              <Pair
                name="Plant position"
                label="Anchor"
                p={m.plant}
                disabled={l.lock || !!m.locked || targetWired}
                set={(p) => {
                  if (!m.locked && !targetWired)
                    edit((t) => {
                      t.plant = p;
                    });
                }}
              />
              <Button
                icon="Unlink"
                disabled={l.lock || !!m.locked || targetWired}
                on={() =>
                  edit((t) => {
                    delete t.plant;
                  })
                }
              >
                Release plant
              </Button>
              <p className={s.note}>
                {targetWired
                  ? 'The graph controls this target. Change or disconnect its wire first.'
                  : m.locked
                    ? 'Unlock this effector before moving or releasing it.'
                    : 'Drag the diamond to move the anchor. Release restores the target animation.'}
              </p>
            </>
          ) : (
            <>
              <Button
                icon="Anchor"
                hot
                disabled={!!m.free || !!m.locked || !tip || targetWired || l.lock}
                on={plantHere}
              >
                Plant in scene
              </Button>
              <p className={s.note}>
                {targetWired
                  ? 'Target is wired. Edit its graph to change the contact.'
                  : m.free
                    ? 'Turn off Free on mouse-up to plant the tip.'
                    : m.locked
                      ? 'Unlock this effector before planting it.'
                      : 'Hold the current tip in scene space during contact. The original keys are kept.'}
              </p>
              <Check
                label="Free on mouse-up"
                on={m.free}
                set={(v) =>
                  edit((t) => {
                    t.free = v;
                  })
                }
              />
              <Row label="Target">
                <Pick
                  name="Magnet space"
                  value={m.space}
                  items={['Rig', 'Scene', 'Bone'] as const}
                  set={(v) => changeSpace(v, v === 'Bone' ? b.parent : undefined)}
                />
              </Row>
              {m.space === 'Bone' && (
                <Row label="Follow">
                  <select
                    aria-label="Follow bone"
                    value={m.follow}
                    onChange={(e) => changeSpace('Bone', e.target.value)}
                  >
                    {r.bones
                      .filter((t) => !lineage(r, t.id).includes(b.id))
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                  </select>
                </Row>
              )}
            </>
          )}
          <Row label="Fold">
            <Pick
              name="Effector bend"
              value={m.bend ?? 'Auto'}
              items={['Auto', 'Clockwise', 'Counterclockwise'] as const}
              set={(v) =>
                edit((t) => {
                  t.bend = v;
                })
              }
            />
          </Row>
        </>
      )}
      {!m.plant && (
        <>
          <Choice
            name="Magnet mode"
            items={['Hard', 'Soft'] as const}
            value={m.mode}
            set={(v) =>
              edit((t) => {
                t.mode = v;
                if (v === 'Soft' && tip && !isTip) {
                  const joint =
                    solveAt(
                      { ...l, skeleton: { ...r, magnets: r.magnets?.filter((n) => n.id !== m.id) } },
                      sc,
                      f
                    ).find((j) => j.bone.id === b.id) ?? tip;
                  const a = unapply(joint.basis, joint.a);
                  t.offset = [a[0] - val(l, k('x'), f, sc), a[1] - val(l, k('y'), f, sc)];
                }
              })
            }
          />
          {m.mode === 'Soft' && (
            <Pair
              label="Offset"
              name="Magnet offset"
              p={m.offset}
              set={(n) =>
                edit((t) => {
                  t.offset = n;
                })
              }
            />
          )}
          <Property layer={l} channel={k('x')} label="Target X" unit="px" />
          <Property layer={l} channel={k('y')} label="Target Y" unit="px" />
        </>
      )}
      <Property layer={l} channel={k('gain')} label="Strength" range={[0, 1]} />
      <Row label="Priority">
        <Num
          name="Constraint priority"
          whole
          min={0}
          max={100}
          n={m.priority}
          set={(v) =>
            edit((t) => {
              t.priority = v;
            })
          }
        />
      </Row>
      {isTip && (
        <details className={s.details} open={chain.length < 6}>
          <summary>Propagation · {m.group.length} joints</summary>
          <div className={s.actions}>
            {(['Tip only', 'Two links', 'To root'] as const).map((title, i) => (
              <Button
                key={title}
                hot={chain.slice(0, [1, 2, 64][i]).join(':') === m.group.join(':')}
                on={() =>
                  edit((t) => {
                    t.group = chain.slice(0, [1, 2, 64][i]);
                  })
                }
              >
                {title}
              </Button>
            ))}
          </div>
          <p className={s.note}>
            Only checked joints can turn. Higher priority contacts reserve their chain first.
          </p>
          <div className={s.list}>
            {chain.map((id) => (
              <Check
                key={id}
                label={r.bones.find((b) => b.id === id)!.name}
                on={m.group.includes(id)}
                disabled={m.group.length === 1 && m.group.includes(id)}
                set={(v) =>
                  edit((t) => {
                    t.group = chain.filter((j) => (j === id ? v : t.group.includes(j)));
                  })
                }
              />
            ))}
          </div>
        </details>
      )}
      <Check
        label="Timed contact"
        on={!!m.span}
        set={(v) =>
          edit((t) => {
            t.span = v
              ? { start: at, end: Math.min(at + Math.round(sc.fps) - 1, sc.n - 1), release: 0 }
              : undefined;
          })
        }
      />
      {m.span && (
        <>
          <Row label="In / out">
            <Num
              name="Contact start"
              n={m.span.start}
              min={0}
              max={m.span.end}
              whole
              set={(v) =>
                edit((t) => {
                  t.span = fitContact(t.span!, v, t.span!.end);
                })
              }
            />
            <Num
              name="Contact end"
              n={m.span.end}
              min={m.span.start}
              max={sc.n - 1}
              whole
              set={(v) =>
                edit((t) => {
                  t.span = fitContact(t.span!, t.span!.start, v);
                })
              }
            />
          </Row>
          <Row label="Ease in">
            <Num
              name="Smooth landing frames"
              min={0}
              max={m.span.end - m.span.start - m.span.release}
              n={m.span.attack ?? 0}
              whole
              set={(v) =>
                edit((t) => {
                  t.span!.attack = v;
                })
              }
            />
            fr
          </Row>
          <Row label="Release">
            <Num
              name="Smooth release frames"
              min={0}
              max={m.span.end - m.span.start - (m.span.attack ?? 0)}
              n={m.span.release}
              whole
              set={(v) =>
                edit((t) => {
                  t.span!.release = v;
                })
              }
            />{' '}
            fr
          </Row>
          <div
            className={s.envelope}
            data-contact-envelope=""
            aria-label={`Contact envelope · ${Math.round(gain * 100)}%`}
          >
            <svg viewBox="0 0 160 30" preserveAspectRatio="none" aria-hidden="true">
              <path
                d={`M0 29 ${Array.from({ length: 81 }, (_, i) => `L${2 * i} ${28 - 24 * contactAt(m, m.span!.start + ((m.span!.end - m.span!.start) * i) / 80)}`).join(' ')} L160 29Z`}
              />
              {at >= m.span.start && at <= m.span.end && (
                <path
                  d={`M${m.span.end === m.span.start ? 80 : (160 * (at - m.span.start)) / (m.span.end - m.span.start)} 1v28`}
                />
              )}
            </svg>
            <span>{Math.round(gain * 100)}%</span>
          </div>
        </>
      )}
      <div className={s.actions}>
        <Button
          icon="DiamondPlus"
          on={() =>
            edit((_, a) =>
              writePose(
                a,
                {
                  [k('on')]: +active,
                  [k('x')]: val(a, k('x')),
                  [k('y')]: val(a, k('y')),
                  [k('gain')]: val(a, k('gain')),
                },
                true
              )
            )
          }
        >
          Key contact
        </Button>
        <Button icon="Trash2" on={() => edit((_, o) => forgetMagnet(o, m.id))}>
          Remove
        </Button>
      </div>
      <p className={s.note}>
        {m.locked
          ? 'Locked targets do not solve.'
          : m.free
            ? 'Drag the tip to write FK angles with no persistent target.'
            : isTip
              ? 'Drag the tip or diamond with IK. Higher priorities solve first.'
              : `Home is in ${r.bones.find((t) => t.id === b.parent)?.name}’s rest plane.`}
      </p>
    </div>
  );
}
