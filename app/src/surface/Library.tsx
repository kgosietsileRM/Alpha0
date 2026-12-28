import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Icon, tip } from '@/components/controls';
import { star, useShelf } from './collection';
import { clamp } from '@/model/math';
import type { Grade } from './looks';
import s from './Library.module.css';
import { Select } from '@/components/FormControls';

export type Tile = {
  key: string;
  title: string;
  family: string;
  info: string;
  tags?: string;
  custom?: boolean;
  assigned?: boolean;
  kind: 'grade' | 'recipe' | 'project';
  action: string;
  paint: (canvas: HTMLCanvasElement) => void;
  choose: () => void;
  remove?: () => void;
};
// Yield between thumbnails, particularly on artwork linked to another scene.
const queue = new Set<() => void>();
let waiting = false;
function pump() {
  const end = performance.now() + 9;
  for (const draw of queue) {
    queue.delete(draw);
    draw();
    if (performance.now() >= end) break;
  }
  waiting = !!queue.size;
  if (waiting) requestAnimationFrame(pump);
}
function Sample({ tile }: { tile: Tile }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const draw = tile.paint;
  useLayoutEffect(() => {
    const el = ref.current!;
    function paint() {
      try {
        draw(el);
        el.dataset.ready = 'true';
      } catch {
        el.dataset.ready = 'false';
      }
    }
    const visible = new IntersectionObserver(([r]) => {
      if (!r.isIntersecting) return;
      visible.disconnect();
      queue.add(paint);
      if (!waiting) {
        waiting = true;
        requestAnimationFrame(pump);
      }
    });
    visible.observe(el);
    return () => {
      visible.disconnect();
      queue.delete(paint);
    };
  }, [draw]);
  return <canvas width={126} height={126} aria-hidden="true" ref={ref} />;
}
/** A small analytic swatch shows tint, roughness, metallic, sheen and coat
 * without allocating a WebGL scene per button. The large proof always uses
 * the real evaluated graph including every map and any incoming drivers. */
export function tintSphere(el: HTMLCanvasElement, grade: Grade) {
  const c = el.getContext('2d')!,
    w = el.width;
  const image = c.createImageData(w, w),
    d = image.data;
  const p = grade.params,
    rough = Number(p.roughness ?? 52) * 0.01,
    metal = Number(p.metallic ?? 0) * 0.01,
    glass = Number(p.transmit ?? 0) * 0.01,
    sheen = Number(p.sheen ?? 0) * 0.01,
    coat = Number(p.coat ?? 0) * 0.01,
    emission = Number(p.glow ?? 0) * 0.01;
  const rgb = (s: string) => [1, 3, 5].map((a) => parseInt(s.slice(a, a + 2), 16));
  const base = rgb(grade.sample),
    radiance = rgb(String(p.radiance ?? grade.sample));
  for (let i = 0; i < w * w; i++) {
    const x = (((i % w) + 0.5) * 2) / w - 1,
      y = ((Math.floor(i / w) + 0.5) * 2) / w - 1;
    const z2 = 1 - x * x - y * y;
    if (z2 <= 0) continue;
    const z = Math.sqrt(z2),
      edge = (1 - z) ** 2;
    const lum = Math.max(0, -0.51 * x - 0.72 * y + 0.47 * z);
    const lobe = Math.max(0, -0.3 * x - 0.425 * y + 0.852 * z);
    const glint = lobe ** (12 + 175 * (1 - rough) ** 3) * (0.8 - 0.64 * rough) + coat * lobe ** 268 * 0.88;
    const band = Math.abs(2 * y * z + 0.055);
    const strip = (0.9 + 0.12 * lum) * Math.exp((-band * band) / (0.004 + 0.24 * rough * rough));
    const shine = (0.8 - 0.7 * rough) * Math.max(0, 0.82 * x - 0.12 * y - 0.46 * z) ** 5;
    const color =
      (0.2 + lum * 0.89 + edge * 0.48) * (1 - 0.54 * metal) +
      metal * (0.9 * strip + 0.38 * lum) +
      glass * (0.32 + 0.32 * y) +
      sheen * 0.8 * edge;
    for (let j = 0; j < 3; j++)
      d[4 * i + j] =
        base[j] * (color + 0.45 * glint * metal) +
        radiance[j] * emission * 0.51 +
        255 * (glint * (1 - 0.56 * metal) + shine + edge * (0.07 + 0.23 * glass + 0.17 * coat));
    d[4 * i + 3] = 255 * clamp(z2 * w * 0.275, 0, 1);
  }
  c.putImageData(image, 0, 0);
}
export function MiniSphere({ grade }: { grade: Grade }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => tintSphere(ref.current!, grade), [grade]);
  return <canvas width={64} height={64} ref={ref} aria-hidden="true" />;
}
function Card({ tile, starred }: { tile: Tile; starred: boolean }) {
  const [ask, confirm] = useState(false);
  const { key, title, action, kind, remove } = tile;
  return (
    <div className={s.card} data-assigned={tile.assigned || undefined}>
      <button
        type="button"
        className={s.pick}
        onClick={tile.choose}
        data-grade={kind === 'grade' ? title : undefined}
        data-recipe={kind === 'recipe' ? title : undefined}
        data-project-swatch={kind === 'project' ? key : undefined}
        aria-label={action}
        title={action}
      >
        <div className={s.dish}>
          <Sample tile={tile} />
        </div>
        <b>{title}</b>
        <small>{tile.info}</small>
      </button>
      {kind !== 'project' && (
        <button
          type="button"
          className={s.star}
          aria-pressed={starred}
          {...tip((starred ? 'Unstar ' : 'Star ') + title)}
          onClick={() => star(key)}
        >
          <Icon name="Star" size={14} />
        </button>
      )}
      {tile.assigned && (
        <span className={s.using}>
          <Icon name="Check" size={13} /> In use
        </span>
      )}
      {remove && (
        <button
          className={s.remove}
          type="button"
          {...tip('Delete finish ' + title)}
          onClick={() => confirm(true)}
        >
          <Icon name="Trash2" size={13} />
        </button>
      )}
      {ask && remove && (
        <div className={s.warning}>
          Delete this finish?
          <button type="button" onClick={() => confirm(false)}>
            Keep
          </button>
          <button type="button" onClick={remove}>
            Delete
          </button>
        </div>
      )}
    </div>
  );
}
export function Library({
  tiles,
  personal,
  hint,
  tools,
  back,
}: {
  tiles: Tile[];
  personal: 'Project' | 'Personal';
  hint: string;
  tools?: ReactNode;
  back?: () => void;
}) {
  const { stars, session } = useShelf();
  const [term, search] = useState(''),
    [category, filter] = useState('All'),
    [tab, choose] = useState('All');
  const families = [...new Set(tiles.filter((t) => !t.custom).map((t) => t.family))].sort();
  const pick = (t: Tile) => tab === 'All' || (tab === 'Starred' ? stars.includes(t.key) : t.custom);
  const list = tiles.filter(
    (t) =>
      pick(t) &&
      (category === 'All' || t.family === category) &&
      term
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .every((k) => `${t.title} ${t.family} ${t.info} ${t.tags ?? ''}`.toLowerCase().includes(k))
  );
  const scroll = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (scroll.current) scroll.current.scrollTop = 0;
  }, [term, category, tab]);
  return (
    <section className={s.library} data-material-library={personal} aria-label="Material library">
      <div className={s.strip}>
        <div className={s.tabs}>
          {['All', 'Starred', personal].map((t) => (
            <button
              type="button"
              key={t}
              aria-pressed={tab === t}
              onClick={() => {
                choose(t);
                filter('All');
              }}
            >
              {t === 'Starred' && <Icon name="Star" size={13} />}
              {t}
              {t === 'All' && <small>{tiles.length}</small>}
            </button>
          ))}
        </div>
        <label className={s.search}>
          <Icon name="Search" size={14} />
          <input
            type="search"
            aria-label="Search materials"
            placeholder="Search materials"
            value={term}
            onChange={(e) => search(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && term) {
                e.stopPropagation();
                search('');
              }
            }}
          />
        </label>
        <Select
          className={s.fieldSelect}
          ariaLabel="Material category"
          value={category}
          onChange={filter}
          disabled={tab === personal}
          options={[
            { value: 'All', label: 'All categories' },
            ...families.map((t) => ({ value: t, label: t })),
          ]}
        />
      </div>
      <div className={s.scroll} ref={scroll}>
        <div className={s.caption}>
          <span>
            {tab === 'All'
              ? 'Material library'
              : tab === 'Starred'
                ? 'Starred presets'
                : personal + ' library'}{' '}
            · {list.length}
          </span>
          <span>{session ? 'Session only' : hint}</span>
        </div>
        <div className={s.grid}>
          {list.map((tile) => (
            <Card tile={tile} key={tile.key} starred={stars.includes(tile.key)} />
          ))}
        </div>
        {!list.length && (
          <div className={s.empty}>
            <Icon name="SwatchBook" size={23} />
            <strong>
              {term || category !== 'All'
                ? 'No results'
                : tab === 'Starred'
                  ? 'Star a preset to find it here.'
                  : personal === 'Project'
                    ? 'Choose a preset to create your first project material.'
                    : 'Save a finish to reuse it on another shader.'}
            </strong>
            <button
              type="button"
              onClick={() => {
                search('');
                filter('All');
                choose('All');
              }}
            >
              Show all
            </button>
          </div>
        )}
      </div>
      <div className={s.actions}>
        {tools}
        <span className="flex" />
        {back && (
          <button type="button" className={s.back} onClick={back}>
            <Icon name="ArrowLeft" size={14} />
            Back to editor
          </button>
        )}
      </div>
    </section>
  );
}
