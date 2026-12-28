import { altOn, targetSize, shiftOn, constrainedBox } from '@/draw/contact';
import { exportArchive } from '@/engine/archive';
import { makeCanvas, $ } from '@/app/dom';
import { modal, say } from '@/app/overlays';
import { field, numField, two, help } from '@/components/Fields';
import { paintOverlay, renderScene } from '@/engine/compositor';
import { chooseDestination, destinationResultMessage, writeDestination } from '@/engine/saveFile';
import { dist } from '@/ink/curves';
import { zoom } from '@/ink/targets';
import type { At } from '@/ink/input';
import { clamp, copy, pad } from '@/model/math';
import type { Box, Point } from '@/model/types';
import { scene } from '@/state/access';
import { readUI } from '@/state/editor';
import { mutate } from '@/state/history';
import { catalog, type ArtTool } from './catalog';
import { hex } from './color';
import { corners, inside, rect } from './geometry';
import { trace } from './gestures';
import { setting } from './memory';
import type { Mark, Page } from './types';

export function fitBox([x, y, w, h]: Box): Box {
  const sc = scene(),
    a = clamp(Math.round(x), 0, sc.w - 1),
    b = clamp(Math.round(y), 0, sc.h - 1);
  return [a, b, clamp(Math.round(w), 1, sc.w - a), clamp(Math.round(h), 1, sc.h - b)];
}
export function areaDialog(i = readUI().art.board) {
  const sc = scene(),
    item = sc.desk?.areas?.[i];
  if (!item) return say('Draw or select an area first', 'Info');
  const [x, y, w, h] = item.box;
  modal(
    catalog[item.kind].name,
    <>
      {field('Area name', 'name', item.name, 'text', { required: true, maxLength: 80 })}
      {two(numField('X', 'x', x, 0, sc.w - 1), numField('Y', 'y', y, 0, sc.h - 1))}
      {two(numField('Width', 'w', w, 1, sc.w), numField('Height', 'h', h, 1, sc.h))}
      {help('Areas are clipped to the scene. They do not change the animation or appear in a movie.')}
    </>,
    {
      icon: 'PanelsTopLeft',
      ok: 'Update area',
      submit: (v) =>
        mutate(() => {
          item.name = v.name;
          item.box = fitBox([+v.x, +v.y, +v.w, +v.h]);
        }),
    }
  );
}
export function areaDown(t: ArtTool, e: PointerEvent, at: At) {
  const p = at(e),
    sc = scene(),
    items = sc.desk?.areas || [],
    r = targetSize(10) / zoom(),
    index = readUI().art.board;
  const eligible = (i: number) =>
    !!items[i] && (t === 'sliceSelect' || (t !== 'slice' && items[i].kind === t));
  const hit = (i: number) => eligible(i) && inside(items[i].box, p, r);
  const j = hit(index) ? index : items.findLastIndex((_, i) => hit(i));
  if (j < 0 && t === 'sliceSelect') return say('Click inside a slice, print region or artboard', 'Info');
  const box = j >= 0 ? items[j].box : undefined,
    handle = box ? corners(box).findIndex((q) => dist(q, p) <= r) : -1;
  const project = (q: Point, start: Point, ev: PointerEvent): Box => {
    if (!box) return fitBox(rect(start, q));
    if (handle !== -1) {
      const [x, y, w, h] = box;
      const anchor: Point = altOn(ev) ? [x + w / 2, y + h / 2] : corners(box)[(handle + 2) % 4];
      const [first, last] = constrainedBox(anchor, q, readUI().art.aspect, shiftOn(ev), altOn(ev));
      return fitBox(rect(first, last));
    }
    return [
      clamp(Math.round(box[0] + q[0] - p[0]), 0, sc.w - box[2]),
      clamp(Math.round(box[1] + q[1] - p[1]), 0, sc.h - box[3]),
      box[2],
      box[3],
    ];
  };
  if (j >= 0) {
    setting({ board: j });
    paintOverlay();
  }
  trace(
    e,
    at,
    'box',
    (pts, ev, moved) => {
      if (j >= 0 && !moved) {
        if (e.detail >= 2) areaDialog(j);
        return;
      }
      const b = moved
        ? project(pts.at(-1)!, pts[0], ev)
        : fitBox([p[0] - sc.w * 0.15, p[1] - sc.h * 0.24, sc.w * 0.3, sc.h * 0.48]);
      if (!b[2] || !b[3]) return;
      mutate(() => {
        const a = ((sc.desk ??= {}).areas ??= []);
        if (j >= 0) a[j].box = b;
        else {
          a.push({ kind: t as Page['kind'], box: b, name: catalog[t].name + ' ' + pad(a.length + 1) });
          setting({ board: a.length - 1 });
        }
      }, `${b[2]} × ${b[3]} px`);
    },
    (pts, ev) => {
      const b = project(pts.at(-1)!, pts[0], ev),
        c = corners(b);
      return { pts: [c[0], c[2]], label: readUI().art.feedback ? b[2] + ' × ' + b[3] + ' px' : undefined };
    },
    box ? false : undefined
  );
}
export async function areaAction(action: string) {
  const sc = scene(),
    a = sc.desk?.areas || [],
    j = readUI().art.board,
    item = a[j];
  if (action === 'edit') return areaDialog();
  if (action !== 'all' && !item) return say('Select an export area first', 'Info');
  if (action === 'remove')
    return mutate(() => {
      a.splice(j, 1);
      setting({ board: Math.min(a.length - 1, j) });
    });
  if (!a.length) return;
  // The browser picker requires a user gesture, so choose before encoding.
  let target: Awaited<ReturnType<typeof chooseDestination>> = null;
  if (action !== 'print') {
    const all = action === 'all';
    const name = all ? 'Alpha0 areas.zip' : item.name.replace(/[^a-z0-9 _-]+/gi, '-') + '.png';
    try {
      target = await chooseDestination(
        name,
        all ? 'zip' : 'png',
        all ? 'application/zip' : 'image/png',
        'Export area'
      );
    } catch (error) {
      return say('Export failed: ' + (error instanceof Error ? error.message : String(error)), 'CircleAlert');
    }
    if (!target) return;
  }
  const save = async (blob: Blob) => {
    if (!target) return;
    try {
      const result = await writeDestination(target, blob);
      if (result !== 'cancelled') say(destinationResultMessage(target, result), 'FileDown');
    } catch (error) {
      say('Export failed: ' + (error instanceof Error ? error.message : String(error)), 'CircleAlert');
    }
  };
  const c = makeCanvas(sc.w, sc.h);
  renderScene(c, sc, readUI().frame, { output: true });
  const files: Record<string, Uint8Array> = {};
  let n = 0;
  for (const page of action === 'all' ? a : [item]) {
    const [x, y, w, h] = fitBox(page.box),
      part = makeCanvas(w, h);
    part.getContext('2d')!.drawImage(c, -x, -y);
    const name = page.name.replace(/[^a-z0-9 _-]+/gi, '-') + '.png';
    if (action === 'print') {
      const preview = part.toDataURL();
      modal(
        'Print preview',
        <>
          <img
            alt={name}
            style={{
              display: 'block',
              maxWidth: '100%',
              maxHeight: '60vh',
              background: '#fff',
              margin: 'auto',
            }}
            src={preview}
          />
          {help('Print at page size or export the full-resolution PNG.')}
        </>,
        {
          width: 560,
          ok: 'Print',
          submit: () => {
            const img = document.createElement('img');
            img.id = 'kinetic-print';
            img.src = preview;
            document.body.append(img);
            img
              .decode()
              .then(() => {
                window.print();
                img.remove();
              })
              .catch(() => img.remove());
          },
        }
      );
      return;
    }
    const blob = await new Promise<Blob | null>((r) => part.toBlob(r, 'image/png'));
    if (!blob) return say('Image could not be encoded', 'Info');
    if (action !== 'all') return save(blob);
    files[pad(++n) + ' ' + name] = new Uint8Array(await blob.arrayBuffer());
  }
  if (n) await save(new Blob([await exportArchive(files)], { type: 'application/zip' }));
}
export function sampleColor([x, y]: Point) {
  const c = $('preview'),
    ctx = c.getContext('2d')!,
    sc = scene(),
    u = clamp(Math.floor((x * c.width) / sc.w), 0, c.width - 1),
    v = clamp(Math.floor((y * c.height) / sc.h), 0, c.height - 1);
  const r = Math.floor(readUI().art.sampleSize / 2);
  if (!r) return hex(ctx.getImageData(u, v, 1, 1).data);
  const ax = Math.max(0, u - r),
    ay = Math.max(0, v - r),
    bits = ctx.getImageData(
      ax,
      ay,
      Math.min(c.width, u + r + 1) - ax,
      Math.min(c.height, v + r + 1) - ay
    ).data;
  let n = 0;
  const rgb = [0, 0, 0];
  for (let j = 0; j < bits.length; j += 4) {
    n += bits[j + 3];
    for (let k = 0; k < 3; k++) rgb[k] += bits[j + k] * bits[j + 3];
  }
  return hex(new Uint8ClampedArray(rgb.map((v) => v / (n || 1))));
}
export function noteDialog(i: number, p?: Point) {
  const item = scene().desk?.marks?.[i];
  modal(
    item ? 'Edit note' : 'New note',
    field('Note', 'text', item?.text || '', 'textarea', {
      focus: true,
      required: true,
      rows: 4,
      maxLength: 1600,
    }),
    {
      ok: 'Save note',
      icon: 'StickyNote',
      submit: (v) =>
        mutate(() => {
          if (item) item.text = v.text;
          else if (p) {
            const list = ((scene().desk ??= {}).marks ??= []);
            list.push({ kind: 'note', p, text: v.text });
            setting({ marker: list.length - 1 });
          }
        }),
    }
  );
}
export function markDown(t: Mark['kind'], e: PointerEvent, at: At) {
  const sc = scene(),
    marks = sc.desk?.marks || [],
    p = at(e);
  const i = marks.findIndex((m) => m.kind === t && dist(m.p, p) * zoom() < targetSize(12));
  const items = marks.filter((m) => m.kind === t);
  if (i >= 0 && altOn(e))
    return mutate(() => {
      marks.splice(i, 1);
      setting({ marker: -1 });
    });
  if (t === 'note' && i < 0) return noteDialog(-1, p);
  if (t === 'sample' && i < 0 && items.length >= 4)
    return say('Four samples placed. Drag one or Alt-click to remove it.', 'Info');
  trace(e, at, 'line', (pts, _, moved) => {
    if (i >= 0 && !moved && t === 'note') return noteDialog(i);
    const q = moved ? pts.at(-1)! : p;
    const text = t === 'sample' ? sampleColor(q) : i >= 0 ? marks[i].text : '';
    mutate(
      () => {
        const list = ((sc.desk ??= {}).marks ??= []);
        if (i >= 0) {
          list[i].p = q;
          list[i].text = text;
        } else list.push({ kind: t, p: q, text });
        setting({ marker: i >= 0 ? i : list.length - 1, showMarks: true });
      },
      t === 'count' ? `${items.length + (i < 0 ? 1 : 0)} counted` : text || 'Marker moved'
    );
  });
}
export function eraseMarks(t: string) {
  const sc = scene();
  if (!sc.desk?.marks) return;
  const list = copy(sc.desk.marks);
  mutate(() => {
    sc.desk!.marks = list.filter((a) => a.kind !== t);
    setting({ marker: -1 });
  });
}
