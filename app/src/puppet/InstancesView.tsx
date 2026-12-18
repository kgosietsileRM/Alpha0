import { useState } from 'react';
import { confirmDialog } from '@/components/Fields';
import { Property } from '@/components/PropertyFields';
import { val } from '@/model/interpolate';
import { copy } from '@/model/math';
import type { Layer, Scene } from '@/model/types';
import { workingProject, useEditor } from '@/state/editor';
import { scene, put } from '@/state/access';
import { editLayer } from '@/state/history';
import { go } from '@/engine/transport';
import { localIssue, localize, relink } from './instances';
import { Button, Head, Row, Num } from './Fields';
import s from './Panel.module.css';
export function InstanceMotion({ l, source }: { l: Layer; source: Scene }) {
  const [selected, set] = useState(''),
    f = useEditor((st) => st.ui.frame),
    [frame, move] = useState(0);
  const keys = (l.localMotion ?? []).flatMap((m) => Object.values(m.channels));
  const active = keys.includes(selected) ? selected : (keys.find((k) => l.props[k].keys.length) ?? keys[0]);
  if (!source.layers.some((o) => o.skeleton?.bones.length)) return null;
  const frames = [
    ...new Set(l.localMotion?.flatMap((m) => m.weights.flatMap((s) => s.keys.map((k) => k.f)))),
  ].sort((a, b) => a - b);
  const sample = frames.includes(frame) ? frame : frames[0],
    issue = l.localMotion ? undefined : localIssue(l, source, scene());
  return (
    <div className={s.panel} data-instance-motion="">
      <Head icon={l.localMotion ? 'Diamond' : 'Link'} meta={l.localMotion ? 'Scene keys' : 'Linked'}>
        Rig motion
      </Head>
      {!l.localMotion ? (
        <>
          <p className={s.note}>
            Play the shared animation at this copy’s speed, or copy just the rig keys to the main timeline.
          </p>
          <Row label="Speed">
            <Num
              name="Instance speed"
              n={l.rate ?? 1}
              step={0.05}
              min={0.01}
              max={32}
              set={(v) =>
                editLayer((a) => {
                  a.rate = v;
                })
              }
            />
            ×
          </Row>
          <Row label="Offset">
            <Num
              name="Instance offset"
              n={l.offset}
              whole
              set={(v) =>
                editLayer((a) => {
                  a.offset = v;
                })
              }
            />{' '}
            fr
          </Row>
          <Button
            icon="CopyPlus"
            disabled={!!issue}
            on={() =>
              editLayer((a) => {
                localize(a, workingProject().scenes[l.child!], scene());
                a.open = true;
              })
            }
          >
            Make motion independent
          </Button>
          {issue && <span className={s.warn}>{issue}</span>}
        </>
      ) : (
        <>
          <p className={s.note}>
            Artwork stays linked. Local rig keys take priority over shared rig sliders.
          </p>
          {active && (
            <>
              <select aria-label="Instance pose channel" value={active} onChange={(e) => set(e.target.value)}>
                {keys.map((k) => (
                  <option key={k} value={k}>
                    {l.props[k].label}
                  </option>
                ))}
              </select>
              <Property layer={l} channel={active} label="Value" />
              <Button
                icon="DiamondPlus"
                on={() =>
                  editLayer((a) => {
                    for (const k of keys) put(a, k, f, val(a, k));
                  })
                }
              >
                Key instance pose
              </Button>
            </>
          )}
          {frames.length > 0 && (
            <>
              <Row label="Weights">
                <select
                  aria-label="Local weight frame"
                  value={sample}
                  onChange={(e) => {
                    const n = +e.target.value;
                    move(n);
                    go(n);
                  }}
                >
                  {frames.map((n) => (
                    <option key={n} value={n}>
                      Frame {n}
                    </option>
                  ))}
                </select>
              </Row>
              <div className={s.actions}>
                <Button
                  disabled={sample === f}
                  on={() =>
                    editLayer((a) => {
                      for (const m of a.localMotion ?? [])
                        for (const s of m.weights) {
                          const from = s.keys.filter((k) => k.f === sample);
                          if (from.length)
                            s.keys = [
                              ...s.keys.filter((k) => k.f !== f),
                              ...from.map((k) => ({ ...copy(k), f })),
                            ].sort((a, b) => a.f - b.f);
                        }
                      move(f);
                    })
                  }
                >
                  Copy to {f}
                </Button>
                <Button
                  on={() =>
                    editLayer((a) => {
                      for (const m of a.localMotion ?? [])
                        for (const s of m.weights) s.keys = s.keys.filter((k) => k.f !== sample);
                    })
                  }
                >
                  Delete key
                </Button>
              </div>
            </>
          )}
          <Button
            icon="Link"
            on={() =>
              confirmDialog(
                'Relink motion?',
                'Discard this copy’s local rig animation and follow the source again. The artwork will not change.',
                'Relink',
                () => editLayer(relink)
              )
            }
          >
            Relink motion
          </Button>
        </>
      )}
    </div>
  );
}
