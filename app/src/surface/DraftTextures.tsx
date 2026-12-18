import { useLayoutEffect, useRef, useState } from 'react';
import { say } from '@/app/overlays';
import { Icon, tip } from '@/components/controls';
import { fileData, loadImg, sources } from '@/engine/compositor';
import { uid } from '@/model/math';
import type { MediaItem, Project } from '@/model/types';
import type { NodeGraph } from '@/nodes/types';
import { channels, type MapID } from './model';
import s from './FinishStudio.module.css';

type Staged = { item: MediaItem; image: HTMLImageElement; data: string; bytes: number };
const types = ['image/png', 'image/jpeg', 'image/webp', 'image/avif'];
function decode(file: File) {
  return new Promise<string>((ok, fail) => {
    const reader = new FileReader();
    reader.onerror = () => fail(Error('Could not read ' + file.name));
    reader.onload = () => ok(String(reader.result));
    reader.readAsDataURL(file);
  });
}
/** Until Apply, an image lives in the decode cache only. Project saves, autosave,
 * undo and the media browser cannot see it. Keep decoded assets for local redo
 * and release unreferenced images on cancel, close or project replacement. */
export function useDraftTextures(current: NodeGraph) {
  const entry = useRef(current),
    alive = useRef(false),
    staged = useRef(new Map<string, Staged>()).current;
  const [busy, loading] = useState(false);
  useLayoutEffect(() => {
    entry.current = current;
  }, [current]);
  useLayoutEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      for (const [id, t] of staged) {
        if (sources[id]?.img === t.image) delete sources[id];
        if (fileData[id] === t.data) delete fileData[id];
      }
      staged.clear();
    };
  }, [staged]);
  async function read(files: File[], apply: (items: MediaItem[]) => boolean) {
    if (!files.length || busy) return;
    if (files.length > 12 || files.some((f) => !types.includes(f.type)))
      return say('Choose up to 12 PNG, JPEG, WebP or AVIF maps.', 'Info');
    const pool = [...staged.values()];
    const bytes = pool.reduce((n, t) => n + t.bytes, 0) + files.reduce((n, t) => n + t.size, 0);
    if (bytes > 64 * 1024 * 1024 || pool.length + files.length > 32)
      return say('Limit this draft to 32 images and 64 MB.', 'Info');
    let pixels = pool.reduce((n, t) => n + t.item.w! * t.item.h!, 0);
    const next: Staged[] = [];
    loading(true);
    try {
      for (const file of files) {
        const data = await decode(file),
          image = await loadImg(data);
        if (!alive.current) return;
        if (current !== entry.current) throw Error('Draft changed. Choose the files again.');
        const w = image.naturalWidth,
          h = image.naturalHeight;
        pixels += w * h;
        if (pixels > 64 * 1024 * 1024) throw Error('These maps exceed 64 megapixels. Try smaller images.');
        const id = uid();
        next.push({ item: { id, name: file.name, type: 'image', w, h }, image, data, bytes: file.size });
      }
      if (!apply(next.map((t) => t.item))) return;
      for (const t of next) {
        const { id, w, h } = t.item;
        sources[id] = { img: t.image, w, h };
        staged.set(id, t);
      }
    } catch (e) {
      if (alive.current) say(e instanceof Error ? e.message : 'Could not open the textures.', 'Info');
    } finally {
      if (alive.current) loading(false);
    }
  }
  const images = [...staged.values()].map((t) => t.item);
  const used = images.filter((t) =>
    current.nodes.some((n) => n.kind === 'imageMap' && n.values.asset === t.id)
  );
  function publish(p: Project) {
    for (const item of used) {
      p.media.push(item);
      fileData[item.id] = staged.get(item.id)!.data;
    }
  }
  // Successful commits transfer ownership of the cache entries to the project.
  // Never free them on a subsequent undo: project redo still needs the image.
  function keep() {
    for (const item of used) staged.delete(item.id);
  }
  return { busy, read, images, used, publish, keep, staged };
}
export function TextureInput({
  busy,
  slot,
  load,
}: {
  busy: boolean;
  slot?: MapID;
  load: (files: File[]) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, mark] = useState(false);
  const label = slot ? 'Load ' + channels[slot] + ' image' : 'Load PBR texture set';
  return (
    <>
      <button
        type="button"
        className={s.importer}
        disabled={busy}
        data-hover={over || undefined}
        {...tip(
          label +
            '|' +
            (slot ? 'Replaces this input in the draft' : 'Drop named maps · Fill empty inputs only')
        )}
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          mark(true);
        }}
        onDragLeave={() => mark(false)}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          mark(false);
          if (!busy) load(Array.from(e.dataTransfer.files));
        }}
        onClick={() => input.current?.click()}
      >
        <Icon name={slot ? 'ImagePlus' : 'Images'} size={14} />
        {busy ? 'Reading…' : slot ? 'Load image' : 'Load PBR set'}
        {!slot && <small>Drop here</small>}
      </button>
      <input
        hidden
        ref={input}
        type="file"
        accept={types.join(',')}
        multiple={!slot}
        aria-label={label + ' files'}
        onChange={(e) => {
          load(Array.from(e.currentTarget.files ?? []));
          e.currentTarget.value = '';
        }}
      />
    </>
  );
}
