import { LiveColor, LiveNumber } from '@/components/LiveFields';
import { ModeSwitch } from '@/art/Mode';
import { ObjectEditor } from '@/ink/Inspector';
import { visibleDrawing } from '@/ink/targets';
import { useEditor, editFrame, selectScene, selectCurrent, patchUI } from '@/state/editor';
import { editLayer } from '@/state/history';
import { members } from '@/nodes/graph';
import type { DrawingLayer, Layer } from '@/model/types';
import { Section, Info } from '@/components/PropertyFields';
import { Btn, Icon, LinkButton, cmd, tip } from '@/components/controls';
import { types } from '@/model/constants';
import { drawingOwner } from './context';

import s from './Studio.module.css';

export function BrushSettings() {
  const value = useEditor((s) => s.ui.brushOpacity);
  return (
    <Info label="Brush opacity">
      <input
        aria-label="Brush opacity"
        type="range"
        min="1"
        max="100"
        value={value}
        onChange={(e) => patchUI({ brushOpacity: +e.currentTarget.value })}
      />
      {value}%
    </Info>
  );
}
export function DrawPanel({ layer: l }: { layer: Layer }) {
  const sc = useEditor(selectScene),
    children = members(sc, l.id);
  return (
    <Section
      id="art"
      title="Draw group"
      actions={<Btn act="rename" label="Rename draw group" icon="Pencil" size={14} />}
    >
      <ModeSwitch />
      <p className={s.note}>
        Vector paths stay editable. Pixel tools work on one drawing at a time. Select an object to convert it,
        or add a blank paint layer here.
      </p>
      <LinkButton act="ink-shelf" icon="PencilRuler">
        All drawing tools
      </LinkButton>
      <BrushSettings />
      <LinkButton act="paint-layer" icon="SquarePlus">
        New paint layer
      </LinkButton>
      {sc.character ? (
        <>
          <div className={s.caption}>Shared controls</div>
          {sc.character.controls.map((d) => (
            <LinkButton key={d.key} act="source-control" value={d.key} icon="SlidersHorizontal">
              {d.name}
            </LinkButton>
          ))}
          <button className={s.primary} {...cmd('source-control')}>
            <Icon name="Plus" />
            New asset property
          </button>
        </>
      ) : (
        <button className={s.primary} {...cmd('asset-create', l.id)}>
          <Icon name="PackageOpen" />
          Convert to asset
        </button>
      )}
      {!!children.length && (
        <>
          <div className={s.caption}>Artwork · {children.length}</div>
          {children.map((child) => (
            <button key={child.id} className={s.entry} {...cmd('pick-layer', child.id)}>
              <i style={{ background: child.color }} />
              <Icon name={child.icon || types[child.type][1]} size={14} />
              <span>{child.name}</span>
              <Icon name="ChevronRight" size={13} />
            </button>
          ))}
        </>
      )}
    </Section>
  );
}
export function ArtBar() {
  const sc = useEditor(selectScene),
    l = useEditor(selectCurrent),
    g = drawingOwner(sc, l);
  const rig = useEditor((s) => s.ui.rigLayer);
  if (!g || !l || rig === l.id) return null;
  return (
    <div className={s.artbar} data-art-bar="">
      <button {...cmd('pick-art', g.id)} {...tip('Select draw group')}>
        <Icon name="PencilRuler" size={14} />
        <span>{g.name}</span>
      </button>
      {sc.character ? (
        <Btn act="source-control" icon="SlidersHorizontal" label="New asset property" size={15} />
      ) : (
        <Btn
          act="asset-create"
          value={g.id}
          label="Convert draw group to asset"
          icon="PackageOpen"
          size={15}
        />
      )}
    </div>
  );
}
export function StrokePanel({ layer }: { layer: DrawingLayer }) {
  // Keep the edited exposure stable for the duration of a parameter drag.
  const f = useEditor(editFrame),
    sc = useEditor(selectScene),
    id = visibleDrawing(layer, f, sc);
  if (!id || !layer.inkPath) return null;
  const line = layer.drawings[id]?.strokes[0];
  if (!line) return null;
  if (line.art) return <ObjectEditor l={layer} id={id} ink={line} />;
  function edit(data: { color?: string; w?: number }) {
    editLayer((l) => {
      const a = l.drawings?.[id]?.strokes[0];
      if (a) Object.assign(a, data);
    });
  }
  return (
    <>
      <Info label="Stroke">
        <LiveColor
          className="swatch"
          aria-label="Vector color"
          value={line.color}
          set={(hex) => edit({ color: hex })}
        />
        {line.color}
        <Btn
          act="sample-ink"
          icon="Palette"
          label="Use this ink"
          onClick={(e) => {
            e.stopPropagation();
            patchUI({
              ink: line.color,
              pen: Math.min(100, line.w),
              brushOpacity: Math.round((line.alpha ?? 1) * 100),
            });
          }}
        />
      </Info>
      <Info label="Width">
        <LiveNumber aria-label="Vector width" min={1} max={500} value={line.w} set={(w) => edit({ w })} />
        px
      </Info>
    </>
  );
}
