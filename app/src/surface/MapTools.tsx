import { Icon, tip } from '@/components/controls';
import { saveLab, tileArchive } from './bake';
import { labelFor, passes, regular, type Lab, type RangeInfo } from './channels';
import { channels, ids } from './model';
import type { Study } from './studio';
import s from './Studio.module.css';
function Distribution({ stats }: { stats: RangeInfo }) {
  const height = Math.max(...stats.bins, 1);
  return (
    <div className={s.dist}>
      <div>
        Luminance <span className="flex" />
        {stats.low} – {stats.high}
      </div>
      <svg viewBox="0 0 256 50" role="img" aria-label="Luminance histogram" preserveAspectRatio="none">
        {[0.25, 0.5, 0.75].map((x) => (
          <path key={x} d={`M ${x * 256} 0v50`} stroke="currentColor" opacity=".22" strokeDasharray="2 3" />
        ))}
        {stats.bins.map((count, i) => {
          const h = 46 * Math.sqrt(count / height);
          return <rect key={i} x={i * 4} y={49 - h} width={3.7} height={h} />;
        })}
      </svg>
      <div>
        Mean {stats.average} <span className="flex" /> Coverage {stats.coverage}%
      </div>
    </div>
  );
}
export function MapTools({ p }: { p: Study }) {
  const { lab, inspect, stats, sc, l, m, f, channel } = p;
  const count = ids.filter((k) => m.maps[k].enabled).length;
  const preview = (patch: Partial<Lab>) => {
    p.show('Tile');
    inspect(patch);
  };
  return (
    <div className={s.lab} data-map-tools="">
      <section className={s.group}>
        <div className={s.line}>
          <h4>Map tools</h4>
          <span className="flex" />
          <button type="button" {...tip('Reset map tools')} onClick={() => preview(regular)}>
            <Icon name="RotateCcw" size={13} />
          </button>
        </div>
        {lab.pass !== 'ORM' && (
          <label className={s.pair}>
            Source
            <select
              aria-label="Map tool source"
              value={channel}
              onChange={(e) => p.selectMap(e.target.value as typeof channel)}
            >
              {ids.map((k) => (
                <option key={k} value={k}>
                  {channels[k]}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className={s.pair}>
          Output
          <select
            aria-label="Map tool output"
            value={lab.pass}
            onChange={(e) => preview({ pass: e.target.value as Lab['pass'] })}
          >
            {passes.map((v) => (
              <option key={v} value={v}>
                {labelFor(v)}
              </option>
            ))}
          </select>
        </label>
        {lab.pass === 'Normal' ? (
          <>
            <label className={s.slider}>
              <span>Relief</span>
              <input
                type="range"
                aria-label="Normal relief"
                min={-10}
                max={10}
                step={0.1}
                value={lab.relief}
                onChange={(e) => preview({ relief: +e.target.value })}
              />
              <output>{lab.relief.toFixed(1)}</output>
            </label>
            <label className={s.pair}>
              Tangent
              <select
                aria-label="Normal convention"
                value={lab.directX ? 'DX' : 'GL'}
                onChange={(e) => preview({ directX: e.target.value === 'DX' })}
              >
                <option value="GL">OpenGL · Y+</option>
                <option value="DX">DirectX · Y−</option>
              </select>
            </label>
            <p>Uses luminance as height and wraps at tile edges. Negative relief inverts the slope.</p>
          </>
        ) : lab.pass === 'ORM' ? (
          <p>R · Occlusion &nbsp; G · Roughness &nbsp; B · Metalness. Disabled maps use neutral values.</p>
        ) : null}
        <button
          type="button"
          {...tip('Repeat tile 3 × 3|Inspect visible seams')}
          aria-pressed={lab.repeat}
          onClick={() => preview({ repeat: !lab.repeat })}
        >
          <Icon name="Grid3X3" size={14} />
          Seam check · 3 × 3
        </button>
        {p.view !== 'Tile' ? (
          <button type="button" onClick={() => p.show('Tile')}>
            Show output
          </button>
        ) : (
          stats && <Distribution stats={stats} />
        )}
      </section>
      <section className={s.group}>
        <h4>
          Export · {m.size} × {m.size}
        </h4>
        <button
          type="button"
          className={s.extract}
          {...tip('Export map tool output as PNG')}
          onClick={() => void saveLab(sc, l, f, m, channel, lab)}
        >
          <Icon name="FileDown" size={15} />
          Save {lab.pass} PNG
        </button>
        <button
          type="button"
          disabled={!count}
          {...tip('Export enabled tile set as ZIP')}
          onClick={() => void tileArchive(sc, l, f, m)}
        >
          <Icon name="Layers" size={15} />
          Tile set ZIP · {count} maps
        </button>
        <p>
          PNG saves one processed tile. ZIP saves the enabled RGBA tiles at this frame. Neither changes the
          material.
        </p>
      </section>
    </div>
  );
}
