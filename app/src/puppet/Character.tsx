import { LiveColor } from '@/components/LiveFields';
import { useState } from 'react';
import { inputDialog } from '@/components/Fields';
import { Property } from '@/components/PropertyFields';
import { run } from '@/commands/registry';
import { selectScene, useEditor } from '@/state/editor';
import { editLayer } from '@/state/history';
import { L } from '@/state/access';
import { val } from '@/model/interpolate';
import { clamp, uid } from '@/model/math';
import { preceding } from '@/model/tracks';
import type { Layer } from '@/model/types';
import { members } from '@/nodes/graph';
import { captureValues, faceChannels, registerPart, releasePart, remapArt } from './author';
import {
  expressions,
  faceKey,
  blinkKey,
  viewKey,
  features,
  type Feature,
  type TurnView,
  type Part,
} from './types';
import { poseTime } from './time';
import { writePose } from './edit';
import { viewAt } from './performance';
import { settings } from './session';
import { Button, Row, Choice, Head, Check, Num, Pair, type RigProps } from './Fields';
import s from './Panel.module.css';
const label = (v: string, fallback: string) => v.trim().slice(0, 48) || fallback;
export function Parts({ l, b }: RigProps) {
  const r = l.skeleton!,
    sc = useEditor(selectScene),
    f = useEditor((st) => st.ui.frame),
    media = useEditor((st) => st.project.media),
    parts = r.parts ?? [],
    symbols = r.symbols ?? [];
  const [slot, pick] = useState(''),
    [target, choose] = useState(''),
    [source, select] = useState('');
  const candidates =
    l.type === 'group'
      ? members(sc, l.id).filter(
          (t) =>
            !t.lock &&
            !t.space &&
            !t.socket2 &&
            !['group', 'camera', 'audio', 'adjust', 'model', 'null'].includes(t.type) &&
            !parts.some((p) => p.layer === t.id)
        )
      : [];
  const targetLayer = candidates.find((t) => t.id === target) ?? candidates[0];
  const part = parts.find((p) => p.layer === slot) ?? parts.find((p) => p.bone === b.id) ?? parts[0];
  const sources = sc.layers.filter(
    (t) => !t.space && ['vector', 'drawing', 'image', 'shape', 'text'].includes(t.type) && t.id !== l.id
  );
  const graphics =
    sources.find((t) => t.id === source) ?? sources.find((t) => t.id !== part?.layer) ?? sources[0];
  const images = media.filter((m) => m.type === 'image' && !m.builtin);
  const active = viewAt(l, sc, f),
    symbol = part && (active?.swaps[part.layer] ?? part.symbol);
  const render = (l: Layer) => (
    <option key={l.id} value={l.id}>
      {l.name}
    </option>
  );
  function edit(fn: (p: Part, l: Layer) => void) {
    editLayer((o) =>
      fn(
        o.skeleton!.parts!.find((p) => p.layer === part.layer)!,
        o
      )
    );
  }
  function forget(id: string) {
    editLayer((a) => {
      const t = a.skeleton!;
      t.symbols = t.symbols?.filter((s) => s.id !== id);
      remapArt(t, (i) => i);
    });
  }
  const capture = () => {
    if (!graphics) return;
    inputDialog('Save artwork symbol', 'Symbol name', graphics.name, (v) =>
      editLayer((o) => {
        (o.skeleton!.symbols ??= []).push({
          id: uid(),
          name: label(v, graphics.name),
          layer: graphics.id,
          frame: f,
          registration: [val(graphics, 'ax', f, sc), val(graphics, 'ay', f, sc)],
        });
      })
    );
  };
  return (
    <div className={s.section}>
      {(targetLayer || l.type === 'group') && (
        <>
          <Head icon="Blend">Mesh parts</Head>
          {parts.some((p) => p.kind === 'Mesh') && !r.surfaces?.some((s) => !s.layer) && (
            <span className={s.note}>
              Only named mesh parts bend. Bind a Whole rig surface in Skin to include other artwork.
            </span>
          )}
          {targetLayer ? (
            <div className={s.row}>
              <select
                aria-label="New mesh part"
                value={targetLayer.id}
                onChange={(e) => choose(e.target.value)}
              >
                {candidates.map(render)}
              </select>
              <Button
                disabled={parts.length >= 64}
                on={() => {
                  editLayer((o) => {
                    registerPart(o, L(targetLayer.id)!, b.id, 'Mesh');
                    o.skeleton!.skin = true;
                  });
                  pick(targetLayer.id);
                  settings({ layer: targetLayer.id });
                }}
              >
                Add part
              </Button>
            </div>
          ) : (
            <p className={s.note}>Add an unbound artwork layer inside the group to skin it separately.</p>
          )}
        </>
      )}
      {part && (
        <div className={s.panel}>
          <Head icon="Layers" meta={`${parts.length} / 64`}>
            Part design
          </Head>
          <select aria-label="Design part" value={part.layer} onChange={(e) => pick(e.target.value)}>
            {parts.map((p) => (
              <option key={p.layer} value={p.layer}>
                {sc.layers.find((t) => t.id === p.layer)?.name} · {p.kind}
              </option>
            ))}
          </select>
          <span className={s.note}>
            {r.bones.find((t) => t.id === part.bone)?.name} · {part.kind}
            {active ? ' · ' + active.name : ''}
          </span>
          <Check
            label="Visible"
            on={!part.hidden}
            set={(v) =>
              edit((p) => {
                p.hidden = !v;
              })
            }
          />
          <Row label="Opacity">
            <Num
              name="Part opacity"
              min={0}
              max={100}
              n={(part.opacity ?? 1) * 100}
              set={(v) =>
                edit((p) => {
                  p.opacity = v / 100;
                })
              }
            />
            %
          </Row>
          <Pair
            name="Part registration"
            label="Register"
            p={part.registration}
            set={(n) =>
              edit((p) => {
                p.registration = n;
              })
            }
          />
          <Row label="Artwork">
            <select
              aria-label="Part symbol"
              value={(active ? active.swaps[part.layer] : symbol) ?? ''}
              onChange={(e) => {
                const id = e.target.value;
                edit((p, o) => {
                  if (active) {
                    const v = o.skeleton!.views!.find((v) => v.id === active.id)!;
                    if (id) v.swaps[p.layer] = id;
                    else delete v.swaps[p.layer];
                  } else p.symbol = id || undefined;
                });
              }}
            >
              <option value="">{active ? 'Shared design' : 'Original layer'}</option>
              {symbols.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </Row>
          {part.kind === 'Mesh' && (
            <div className={s.actions}>
              <Button
                hot
                on={() => {
                  run('rig-tool', 'weights');
                  settings({ layer: part.layer });
                }}
              >
                Edit skin
              </Button>
              <Button on={() => editLayer((o) => releasePart(o.skeleton!, part.layer))}>Release</Button>
            </div>
          )}
          <details className={s.details}>
            <summary>Style & texture</summary>
            <div className={s.section}>
              <Row label="Fill">
                <LiveColor
                  aria-label="Part fill"
                  value={part.fill ?? sc.layers.find((t) => t.id === part.layer)?.fill ?? '#ffffff'}
                  set={(fill) => {
                    edit((p) => {
                      p.fill = fill;
                    });
                  }}
                />
                <Button
                  on={() =>
                    edit((p) => {
                      delete p.fill;
                    })
                  }
                >
                  Inherit
                </Button>
              </Row>
              <Row label="Texture">
                <select
                  aria-label="Part texture"
                  value={part.texture?.asset ?? ''}
                  onChange={(e) => {
                    const item = images.find((t) => t.id === e.target.value);
                    edit((p) => {
                      if (!item) {
                        delete p.texture;
                        return;
                      }
                      const w = item.w ?? 100,
                        h = item.h ?? 100;
                      p.texture = { asset: item.id, bounds: [-w / 2, -h / 2, w, h], rotation: 0 };
                    });
                  }}
                >
                  <option value="">None</option>
                  {images.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </Row>
              {!images.length && <p className={s.note}>Import a bitmap to use as a texture.</p>}
              {symbol && part.texture && (
                <p className={s.note}>
                  The symbol replaces this texture. Return to the original layer to see it again.
                </p>
              )}
              {part.texture && (
                <>
                  <Pair
                    label="Position"
                    name="Texture"
                    p={[part.texture.bounds[0], part.texture.bounds[1]]}
                    set={(xy) =>
                      edit((p) => {
                        p.texture!.bounds.splice(0, 2, ...xy);
                      })
                    }
                  />
                  <Row label="Size">
                    {[2, 3].map((i) => (
                      <Num
                        key={i}
                        name={i === 2 ? 'Texture width' : 'Texture height'}
                        min={0.1}
                        n={part.texture!.bounds[i]}
                        set={(v) =>
                          edit((p) => {
                            p.texture!.bounds[i] = v;
                          })
                        }
                      />
                    ))}
                  </Row>
                  <Row label="Rotate">
                    <Num
                      name="Texture angle"
                      n={part.texture.rotation}
                      set={(v) =>
                        edit((p) => {
                          p.texture!.rotation = v;
                        })
                      }
                    />
                    °
                  </Row>
                </>
              )}
            </div>
          </details>
        </div>
      )}
      {graphics && (
        <>
          <Head icon="Boxes" meta={`${symbols.length} / 64`}>
            Artwork symbols
          </Head>
          <Row label="Source">
            <select aria-label="Symbol source" value={graphics.id} onChange={(e) => select(e.target.value)}>
              {sources.map(render)}
            </select>
          </Row>
          <Button icon="Plus" disabled={symbols.length >= 64} on={capture}>
            Capture symbol
          </Button>
          <p className={s.note}>
            A symbol reads this layer at the captured frame. Swaps align registration points and use the
            matching skin only.
          </p>
          {symbols.map((t) => (
            <details key={t.id} className={s.details}>
              <summary>
                {t.name} · frame {t.frame}
              </summary>
              <div className={s.section}>
                <Pair
                  label="Register"
                  name={t.name + ' registration'}
                  p={t.registration}
                  set={(n) =>
                    editLayer((o) => {
                      o.skeleton!.symbols!.find((i) => i.id === t.id)!.registration = n;
                    })
                  }
                />
                <Button on={() => forget(t.id)}>Delete symbol</Button>
              </div>
            </details>
          ))}
        </>
      )}
    </div>
  );
}
export function FacePanel({ l, b }: RigProps) {
  const r = l.skeleton!,
    sc = useEditor(selectScene),
    f = useEditor((st) => st.ui.frame),
    rows = r.face ?? [],
    point = rows.find((t) => t.bone === b.id),
    keys = l.props[faceKey]?.keys ?? [];
  const at = poseTime(r.loop, f),
    active = clamp(Math.round(preceding(keys, at)?.v ?? keys[0]?.v ?? val(l, faceKey, f, sc)), 0, 5);
  const view = viewAt(l, sc, f),
    views = r.views ?? [];
  const editView = (fn: (v: TurnView) => void) =>
    editLayer((o) => fn(o.skeleton!.views!.find((t) => t.id === view?.id)!));
  const capture = () =>
    inputDialog('Capture turnaround', 'View name', 'View ' + (views.length + 1), (v) =>
      editLayer((o) => {
        faceChannels(o);
        const values = captureValues(o, (k) => val(o, k));
        delete values[viewKey];
        const t = {
          name: label(v, 'View'),
          id: uid(),
          values,
          hidden: [...(view?.hidden ?? [])],
          swaps: { ...view?.swaps },
        };
        (o.skeleton!.views ??= []).push(t);
        writePose(o, { [viewKey]: views.length + 1 });
      })
    );
  const remove = () =>
    editLayer((o) => {
      const i = views.findIndex((t) => t.id === view?.id) + 1;
      o.skeleton!.views!.splice(i - 1, 1);
      const remap = (n: number) => (n === i ? 0 : n > i ? n - 1 : n);
      const channel = o.props[viewKey];
      if (channel) {
        channel.v = remap(channel.v);
        for (const k of channel.keys) k.v = remap(k.v);
      }
      for (const p of o.skeleton!.poses ?? [])
        if (viewKey in p.values) p.values[viewKey] = remap(p.values[viewKey]);
    });
  return (
    <div className={s.section}>
      <Head icon="ScanFace" meta={rows.length + ' points'}>
        Expression
      </Head>
      <Row label="Role">
        <select
          aria-label="Face point"
          value={point?.feature ?? ''}
          onChange={(e) => {
            const feature = e.target.value as Feature;
            editLayer((o) => {
              faceChannels(o);
              const t = o.skeleton!;
              t.face = t.face?.filter((t) => t.bone !== b.id) ?? [];
              if (feature)
                t.face.push({ bone: b.id, feature, amount: Math.max(2, Math.round(b.radius * 0.45)) });
            });
          }}
        >
          <option value="">Not assigned</option>
          {features.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      </Row>
      {point ? (
        <Row label="Travel">
          <Num
            name="Face travel"
            min={0}
            max={10000}
            n={point.amount}
            set={(n) =>
              editLayer((o) => {
                o.skeleton!.face!.find((t) => t.bone === b.id)!.amount = n;
              })
            }
          />
          px
        </Row>
      ) : (
        <p className={s.note}>
          Assign an eye, brow, mouth or jaw to a bone. Its artwork follows the expression.
        </p>
      )}
      <Choice
        name="Expression timing"
        items={['Stepped', 'Blend', 'Independent'] as const}
        value={r.faceTiming ?? 'Stepped'}
        set={(v) =>
          editLayer((o) => {
            o.skeleton!.faceTiming = v;
            faceChannels(o);
          })
        }
      />
      <div className={s.grid}>
        {expressions.map((name, i) => (
          <Button
            key={name}
            hot={active === i}
            on={() =>
              editLayer((o) => {
                faceChannels(o);
                writePose(o, { [faceKey]: i });
              })
            }
          >
            {name}
          </Button>
        ))}
      </div>
      <p className={s.note}>
        {r.faceTiming === 'Independent'
          ? 'Body keys leave face and blink timing alone.'
          : r.faceTiming === 'Blend'
            ? 'Face points interpolate between expressions. Hold keys stay stepped.'
            : 'Changes hold until the next expression.'}
      </p>
      {l.props[blinkKey] && <Property layer={l} channel={blinkKey} label="Blink" range={[0, 1]} />}
      <Button icon="DiamondPlus" on={() => run('rig-key', 'face')}>
        Key face & blink
      </Button>
      <Head icon="Layers" meta={views.length + ' / 32'}>
        Turnaround
      </Head>
      <Row label="View">
        <select
          aria-label="Turnaround view"
          value={view?.id ?? ''}
          onChange={(e) => {
            const id = e.target.value,
              i = views.findIndex((v) => v.id === id);
            editLayer((o) => writePose(o, { ...views[i]?.values, [viewKey]: i + 1 }));
          }}
        >
          <option value="">Shared design</option>
          {views.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </Row>
      <Button hot icon="Plus" on={capture} disabled={views.length >= 32}>
        Capture view
      </Button>
      {view && (
        <div className={s.panel}>
          <Head>{view.name}</Head>
          <p className={s.note}>
            Choose visible parts here. Change their artwork in Parts while this view is active.
          </p>
          <div className={s.list}>
            {r.parts?.map((p) => (
              <Check
                key={p.layer}
                label={sc.layers.find((l) => l.id === p.layer)?.name ?? 'Part'}
                on={!view.hidden.includes(p.layer)}
                set={(on) =>
                  editView((t) => {
                    t.hidden = on ? t.hidden.filter((i) => i !== p.layer) : [...t.hidden, p.layer];
                  })
                }
              />
            ))}
          </div>
          <Button
            on={() =>
              editView((v) => {
                v.values = captureValues(l, (k) => val(l, k, f, sc));
                delete v.values[viewKey];
              })
            }
          >
            Update pose & expression
          </Button>
          <Button on={remove}>Delete view</Button>
        </div>
      )}
    </div>
  );
}
