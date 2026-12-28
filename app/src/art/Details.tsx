import { LiveRange } from '@/components/LiveFields';
import { Checkbox } from '@/components/FormControls';
import type { DrawingLayer, Layer } from '@/model/types';
import { Icon, LinkButton, cmd } from '@/components/controls';
import { Info, Section, Property } from '@/components/PropertyFields';
import { catalog } from './catalog';
import { activeRegion, usePixel } from './pixel/surface';
import { selectScene, useEditor } from '@/state/editor';
import { editLayer } from '@/state/history';
import s from './Studio.module.css';

export function PhotoPanel({ layer: l }: { layer: Layer }) {
  const asset = useEditor((st) => st.project.media.find((a) => a.id === l.photo?.asset));
  return (
    <Section id="content" title="Image frame">
      <Info label="Image">{asset?.name || 'Empty'}</Info>
      <Info label="Frame">
        {l.photo?.shape} · {l.photo?.fit}
      </Info>
      <LinkButton act="art-photo" icon="ImagePlus">
        Place or replace image
      </LinkButton>
      <Property layer={l} channel="width" unit="px" />
      <Property layer={l} channel="height" unit="px" />
      <Property layer={l} channel="hue" unit="°" />
    </Section>
  );
}
function PathOffset({ position }: { position: number }) {
  return (
    <LiveRange
      min={0}
      max={100}
      value={position}
      ariaLabel="Position on path"
      set={(offset) =>
        editLayer((layer) => {
          if (layer.placement) layer.placement.t = offset / 100;
        })
      }
    />
  );
}
export function DrawingDetails({ layer: l, id }: { layer: DrawingLayer; id: number }) {
  const d = l.drawings[id],
    chart = d?.chart,
    active = useEditor((st) => st.ui.tool);
  const mode = useEditor((st) => st.ui.artMode),
    sc = useEditor(selectScene);
  usePixel((st) => st.area);
  const region = mode === 'pixel' && activeRegion();
  if (chart)
    return (
      <div data-graphic="graph" className={s.details}>
        <div>
          <Icon name={catalog[chart.kind].icon} />
          <strong>{catalog[chart.kind].name}</strong>
          <small>{chart.table.trim().split('\n').length} rows</small>
        </div>
        <div className={s.table}>
          {chart.table
            .trim()
            .split('\n')
            .slice(0, 4)
            .map((row, i) => (
              <div key={i}>
                {row
                  .split(/[,;\t]/)
                  .slice(0, 5)
                  .map((a, j) => (
                    <span key={j}>{a.trim()}</span>
                  ))}
              </div>
            ))}
        </div>
        <LinkButton act="art-chart" icon="Sheet">
          Edit graph data
        </LinkButton>
      </div>
    );
  if (l.pixelPlane)
    return (
      <div data-graphic="pixel" className={s.details}>
        <div>
          <Icon name="Grid2x2" />
          <strong>Paint surface</strong>
          <small>{d?.pixels ? 'RGBA' : 'Brush strokes'}</small>
        </div>
        <Info label="Painted area">
          {d?.pixels
            ? `${d.pixels.w} × ${d.pixels.h} px`
            : d?.strokes.length
              ? d.strokes.length + ' strokes'
              : 'Blank'}
        </Info>
        {region && (
          <>
            <Info label="Selection">
              {region.box.w} × {region.box.h} px
            </Info>
            <div className={s.pair}>
              <LinkButton act="art-pixel" value="deselect" icon="SquareDashed">
                Deselect
              </LinkButton>
              <LinkButton act="art-pixel" value="inverse" icon="Contrast">
                Invert
              </LinkButton>
            </div>
          </>
        )}
        <div className={s.pair}>
          <LinkButton act="art-pixel" value="snapshot" icon="Camera">
            Snapshot
          </LinkButton>
          <LinkButton act="art-tool" value="history" icon="History">
            History brush
          </LinkButton>
        </div>
      </div>
    );
  const set = d?.strokes.filter((a) => !!a.art?.symbol);
  if (set?.length)
    return (
      <div data-graphic="symbols" className={s.details}>
        <div>
          <Icon name="SprayCan" />
          <strong>Symbol set</strong>
          <small>{set.length} instances</small>
        </div>
        <div className={s.pair}>
          <LinkButton act="art-tool" value="spray" icon="SprayCan">
            Spray
          </LinkButton>
          <LinkButton act="art-tool" value="shiftSymbols" icon="Move">
            Shift
          </LinkButton>
        </div>
        <p>
          Hold the Symbols icon to size, tint or turn the instances. Use settings to pick a symbol or graphic
          style.
        </p>
      </div>
    );
  if (l.placement) {
    const guide = sc.layers.find((a) => a.id === l.placement?.guide);
    return (
      <div className={s.details}>
        <div>
          <Icon name="Route" />
          <strong>{guide?.name || 'Path attachment'}</strong>
        </div>
        <Info label="Offset">
          <PathOffset position={l.placement.t * 100} /> {Math.round(l.placement.t * 100)}%
        </Info>
        <Checkbox
          ariaLabel="Align to guide"
          checked={l.placement.align}
          onChange={(v) =>
            editLayer((layer) => {
              layer.placement!.align = v;
            })
          }
        >
          Align to guide
        </Checkbox>
      </div>
    );
  }
  if (l.plane)
    return (
      <div className={s.details}>
        <div>
          <Icon name="Scan" />
          <strong>Perspective</strong>
        </div>
        <button
          className={s.action}
          type="button"
          onClick={() =>
            editLayer((layer) => {
              delete layer.plane;
            })
          }
        >
          Release perspective
        </button>
      </div>
    );
  if (active === 'width' && d?.strokes[0]?.art?.widths?.length)
    return (
      <button type="button" {...cmd('art-options')} className={s.action}>
        Width tool · {d.strokes[0].art.widths.length} marks
      </button>
    );
  return null;
}
