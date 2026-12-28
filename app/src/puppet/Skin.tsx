import { useEffect, useRef, useState } from 'react';
import { LinkButton } from '@/components/controls';
import { Property } from '@/components/PropertyFields';
import { confirmDialog } from '@/components/Fields';
import { say } from '@/app/overlays';
import { artworkAlpha, paintPreview, paintOverlay } from '@/engine/compositor';
import { go } from '@/engine/transport';
import { influence } from '@/flat/rig';
import { editor, readUI, selectScene, patchUI, useEditor } from '@/state/editor';
import { cur } from '@/state/access';
import { nativeMask, packMask, primeCoverage } from './coverage';
import type { Box } from '@/model/types';
import type { Coverage } from './types';
import { editLayer } from '@/state/history';
import { type RigProps, Head, Button, Num, Row, Range, Check, Choice, Pick } from './Fields';
import { settings } from './session';
import { makeSurface } from './mesh';
import { surfaceFor, viewAt } from './performance';
import { finishPaint } from './edit';
import { poseTime } from './time';
import { type Surface, type Factor, shapes } from './types';
import s from './Panel.module.css';
import { Select } from '@/components/FormControls';
export function SkinPanel({ l, b }: RigProps) {
  const sc = useEditor(selectScene),
    ui = useEditor((st) => st.ui),
    r = l.skeleton!,
    u = ui.puppet;
  const slots = r.parts?.filter((p) => p.kind === 'Mesh') ?? [],
    part = slots.find((p) => p.layer === u.layer),
    f = ui.frame;
  const mesh = surfaceFor(l, sc, f, part?.layer),
    symbol = part && (viewAt(l, sc, f)?.swaps[part.layer] ?? part.symbol);
  return (
    <div className={s.section}>
      {!!slots.length && (
        <Row label="Surface">
          <Select
            className={s.fieldSelect}
            ariaLabel="Mesh target"
            value={part?.layer ?? ''}
            onChange={(v) => {
              settings({ layer: v || undefined, draft: undefined, factor: undefined });
              paintPreview(true);
            }}
            options={[
              { value: '', label: 'Whole rig' },
              ...slots.map((t) => ({
                value: t.layer,
                label: sc.layers.find((a) => a.id === t.layer)?.name ?? '',
              })),
            ]}
          />
        </Row>
      )}
      <SurfaceEditor
        key={[l.id, part?.layer, symbol, mesh?.id].join(':')}
        l={l}
        b={b}
        mesh={mesh}
        part={part?.layer}
        symbol={symbol}
      />
    </div>
  );
}
function SurfaceEditor({
  l,
  b,
  mesh,
  part,
  symbol,
}: RigProps & { mesh?: Surface; part?: string; symbol?: string }) {
  const sc = useEditor(selectScene),
    ui = useEditor((st) => st.ui),
    r = l.skeleton!,
    u = ui.puppet;
  const [steps, density] = useState(mesh?.steps ?? 12),
    [kind, change] = useState<Surface['kind']>(mesh?.kind ?? 'Grid');
  const [mistake, fail] = useState(''),
    [busy, setBusy] = useState(false);
  const active = useRef(true),
    running = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const f = poseTime(r.loop, ui.frame);
  const draft = u.draft?.surface === mesh?.id ? u.draft : undefined;
  function edit(fn: (t: Surface) => void) {
    editLayer((a) => {
      const s = a.skeleton!.surfaces?.find((s) => s.id === mesh?.id);
      if (s) fn(s);
    });
  }
  async function generate(refine = false) {
    if (running.current) return;
    const state = editor(),
      revision = state.revision,
      documentVersion = state.documentVersion;
    try {
      let box: Box, mask: Coverage | undefined, preparation: Promise<void> | undefined;
      if (mesh && refine) {
        box = mesh.box;
        mask = mesh.mask;
        preparation = mask && primeCoverage(mask);
      } else {
        const capture = artworkAlpha(l, sc, ui.frame, part);
        box = capture.box;
        const native = nativeMask(capture.width, capture.height, capture.pixels);
        if (native)
          preparation = native.then((value) => {
            mask = value;
          });
        else mask = packMask(capture.width, capture.height, capture.pixels, 4);
      }
      if (preparation) {
        running.current = true;
        setBusy(true);
        await preparation;
        if (!active.current) return;
        const now = editor(),
          current = readUI();
        if (
          now.revision !== revision ||
          now.documentVersion !== documentVersion ||
          now.pending ||
          current.scene !== ui.scene ||
          current.frame !== ui.frame ||
          current.rigLayer !== ui.rigLayer ||
          current.rigTool !== ui.rigTool ||
          current.puppet.layer !== ui.puppet.layer ||
          current.puppet.draft ||
          current.puppet.factor ||
          cur()?.id !== l.id
        ) {
          fail('The scene or rig changed. Bind the mesh again.');
          return;
        }
      }
      const next = makeSurface(r, box, refine && mesh ? mesh.kind : kind, steps, mask, mesh, refine);
      if (!mesh) next.volume = 0.65;
      next.layer = part;
      next.symbol = symbol;
      editLayer((a) => {
        const t = a.skeleton!;
        t.skin = true;
        t.surfaces = [...(t.surfaces ?? []).filter((v) => v.id !== next.id), next];
      });
      fail('');
      change(next.kind);
      settings({ wire: true });
      paintOverlay();
    } catch (e) {
      if (active.current) fail(e instanceof Error ? e.message : 'Could not bind the surface');
    } finally {
      running.current = false;
      if (active.current) setBusy(false);
    }
  }
  const keyed = mesh?.keys.filter((k) => k.bone === b.id) ?? [];
  const selected = keyed.find((k) => k.f === f);
  return (
    <>
      <Head
        icon="Blend"
        meta={
          mesh
            ? `${mesh.rest.length} vertices · ${mesh.pins.length} ${mesh.pins.length === 1 ? 'pin' : 'pins'}`
            : 'Quick field'
        }
      >
        {mesh ? mesh.kind + ' skin' : 'Mesh binding'}
      </Head>
      {draft && (
        <div className={s.draft} data-weight-draft="">
          <Head icon="Brush" meta={`${draft.touched.size} vertices`}>
            Stroke preview
          </Head>
          <p className={s.note}>Not in the project yet. Apply before changing frame, joint or tool.</p>
          <div className={s.actions}>
            <Button hot on={() => finishPaint(false)}>
              Rest weights
            </Button>
            <Button hot on={() => finishPaint(true)}>
              Key frame {f}
            </Button>
          </div>
          <Button
            on={() => {
              settings({ draft: undefined });
              paintPreview(true);
            }}
          >
            Discard strokes
          </Button>
        </div>
      )}
      {!mesh && (
        <p className={s.note}>
          {part
            ? 'Bind this design to the shared skeleton.'
            : 'For pins, isolated brush strokes and keyed weights, bind a mesh to this frame’s artwork.'}
        </p>
      )}
      {mesh && (
        <>
          <div className={s.meter} />
          <div className={s.chip}>
            <span>0%</span>
            <span className={s.clip}>{b.name} · alpha protected</span>
            <span>100%</span>
          </div>
          <Choice
            name="Mesh tool"
            items={['Paint', 'Pin', 'Unpin'] as const}
            value={u.meshTool}
            set={(v) => {
              settings({ meshTool: v });
              paintOverlay();
            }}
          />
          {u.meshTool === 'Paint' ? (
            <>
              <Row label="Brush">
                <Pick
                  name="Weight operation"
                  value={u.operation}
                  items={['Add', 'Subtract', 'Replace', 'Smooth'] as const}
                  set={(v) => settings({ operation: v })}
                />
              </Row>
              <Range
                name="Brush pressure"
                label="Pressure"
                n={u.paintStrength}
                min={0.01}
                set={(v) => settings({ paintStrength: v })}
              />
              <Range
                name="Weight brush hardness"
                label="Hardness"
                n={u.hardness}
                set={(hardness) => settings({ hardness })}
              />
              <p className={s.note}>Alt-click to sample a weight. Hold Shift to subtract.</p>
              {u.operation === 'Replace' && (
                <Range
                  name="Replace weight"
                  label="Weight"
                  n={u.replace}
                  set={(v) => settings({ replace: v })}
                />
              )}
            </>
          ) : (
            <>
              <p className={s.note}>
                {u.meshTool === 'Pin'
                  ? 'Click to pin the highlighted vertex. Drag a pin to move it, or click it to apply the new strength.'
                  : 'Click directly on a pin to remove it.'}
              </p>
              <Range
                name="Pin strength"
                label="Strength"
                min={0.01}
                n={u.pinStrength}
                set={(v) => settings({ pinStrength: v })}
              />
              <Button
                disabled={!mesh.pins.length}
                on={() =>
                  edit((t) => {
                    t.pins = [];
                  })
                }
              >
                Clear pins
              </Button>
            </>
          )}
          <div className={s.row}>
            <Check
              label="Heatmap"
              on={u.heat}
              set={(heat) => {
                settings({ heat });
                paintOverlay();
              }}
            />
            <Check
              label="Show wireframe"
              on={u.wire}
              set={(v) => {
                settings({ wire: v });
                paintOverlay();
              }}
            />
          </div>
        </>
      )}
      {(!mesh || u.meshTool === 'Paint') && (
        <Range
          name="Weight brush radius"
          label="Radius"
          n={ui.brushRadius}
          min={2}
          max={480}
          step={1}
          set={(v) => patchUI({ brushRadius: v })}
        />
      )}
      {mesh && (
        <FactorPreview
          mesh={mesh}
          apply={(factor, volume) =>
            edit((t) => {
              t.factor = factor;
              t.volume = volume;
            })
          }
        />
      )}
      <div className={s.panel}>
        <Choice
          name="Mesh topology"
          value={kind}
          disabled={busy}
          items={['Grid', 'Silhouette'] as const}
          set={(v) => change(v)}
        />
        <Row label="Steps">
          <Num name="Mesh density" whole min={2} max={32} n={steps} set={density} disabled={busy} />
          <span className={s.meta}>2 – 32</span>
        </Row>
        <div className={s.actions}>
          <Button hot={!mesh} disabled={busy || !!draft || !!u.factor} icon="Grid3X3" on={() => generate()}>
            {busy ? 'Preparing mesh…' : mesh ? 'Regenerate' : 'Bind mesh'}
          </Button>
          {mesh && (
            <Button
              hot
              disabled={busy || !!draft || !!u.factor || mesh.steps >= 32}
              on={() => {
                if (steps <= mesh.steps) {
                  density(Math.min(32, mesh.steps * 2));
                  fail('Higher density ready. Press Subdivide to transfer weights and keys.');
                  return;
                }
                generate(true);
              }}
            >
              Subdivide
            </Button>
          )}
        </div>
        {mistake && (
          <div role="status" className={s.warn}>
            {mistake}
          </div>
        )}
        {mesh && (
          <p className={s.note}>
            Bound at {mesh.steps} steps. Subdivision keeps the original vertices. Regenerate to refresh the
            alpha mask.
          </p>
        )}
      </div>
      {mesh ? (
        <>
          <Head icon="Diamond" meta={`${keyed.length} keys`}>
            Weight animation
          </Head>
          {keyed.length > 0 ? (
            <div className={s.list}>
              {keyed.map((k) => (
                <Button key={k.f} hot={k.f === f} on={() => go(k.f)}>
                  Frame {k.f} · {k.samples.length} samples {k.hold ? ' · Hold' : ''}
                </Button>
              ))}
            </div>
          ) : (
            <p className={s.note}>
              Paint on the mesh and choose Key frame to animate just this bone’s affected vertices.
            </p>
          )}
          {selected && (
            <>
              <Check
                label="Hold weight key"
                on={selected.hold}
                set={(v) =>
                  edit((t) => {
                    t.keys.find((k) => k.f === f && k.bone === b.id)!.hold = v;
                  })
                }
              />
              <Button
                on={() =>
                  edit((t) => {
                    t.keys = t.keys.filter((k) => k.f !== f || k.bone !== b.id);
                  })
                }
              >
                Remove weight key
              </Button>
            </>
          )}
          <Property layer={l} channel={influence} label="Skin mix" range={[0, 100]} unit="%" />
          <Button
            disabled={!!draft}
            on={() =>
              confirmDialog(
                'Unbind this mesh?',
                'Its painted weights, keys and pins will be removed. The artwork and skeleton stay editable.',
                'Unbind',
                () =>
                  editLayer((a) => {
                    a.skeleton!.surfaces = a.skeleton!.surfaces!.filter((s) => s.id !== mesh.id);
                  })
              )
            }
          >
            Unbind mesh
          </Button>
        </>
      ) : (
        !part && (
          <>
            <Head>Quick weights</Head>
            <p className={s.note}>
              Without a mesh, brush directly into the automatic field. Hold Shift to erase.
            </p>
            <LinkButton act="rig-clear" icon="RotateCcw">
              Restore auto weights
            </LinkButton>
          </>
        )
      )}
    </>
  );
}
function FactorPreview({
  mesh,
  apply,
}: {
  mesh: Surface;
  apply: (v: Factor | undefined, volume?: number) => void;
}) {
  const u = useEditor((st) => st.ui.puppet),
    pending = u.factor?.id === mesh.id ? u.factor : undefined;
  const volume = pending?.volume ?? mesh.volume;
  const v: Factor = pending?.value ??
    mesh.factor ?? { shape: 'Linear', power: 2, strength: 1, on: 'Weights' };
  function preview(patch?: Partial<Factor>, size = volume) {
    if (u.draft) return say('Apply or discard the brush preview first', 'Info');
    settings({ factor: { id: mesh.id, value: patch ? { ...v, ...patch } : pending?.value, volume: size } });
    paintPreview(true);
  }
  return (
    <div className={pending ? s.draft : s.panel}>
      <Head icon="Activity" meta={pending ? 'Preview' : mesh.factor ? 'Applied' : undefined}>
        Deformation factor
      </Head>
      <Range
        name="Preserve volume"
        label="Volume"
        n={volume ?? 0}
        set={(value) => preview(undefined, value)}
      />
      <p className={s.note}>Keep thickness at bent joints. Set to 0% for linear skinning.</p>
      <Row label="Shape">
        <Pick name="Factor shape" value={v.shape} items={shapes} set={(shape) => preview({ shape })} />
      </Row>
      <Choice
        name="Map factor to"
        items={['Weights', 'Deformation'] as const}
        value={v.on}
        set={(on) => preview({ on })}
      />
      <Range
        name="Factor strength"
        label="Strength"
        n={v.strength}
        set={(strength) => preview({ strength })}
      />
      {['Curve', 'Falloff'].includes(v.shape) && (
        <Range
          name="Curve power"
          label="Power"
          min={0.1}
          max={8}
          step={0.1}
          n={v.power}
          set={(power) => preview({ power })}
        />
      )}
      {pending ? (
        <div className={s.actions}>
          <Button hot on={() => apply(pending.value ?? mesh.factor, volume)}>
            Apply factor
          </Button>
          <Button
            on={() => {
              settings({ factor: undefined });
              paintPreview(true);
            }}
          >
            Cancel
          </Button>
        </div>
      ) : (
        mesh.factor && <Button on={() => apply(undefined, volume)}>Clear factor</Button>
      )}
    </div>
  );
}
