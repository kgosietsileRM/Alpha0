import { useMemo, useState } from 'react';
import type { Layer, Scene } from '@/model/types';
import { copy, uid } from '@/model/math';
import { say } from '@/app/overlays';
import { Icon, tip } from '@/components/controls';
import { useEditor, workingProject } from '@/state/editor';
import { mutate } from '@/state/history';
import type { GraphNode } from '@/nodes/types';
import { materialPreview } from './shade';
import { layered, recipes, type Recipe } from './coats';
import { ids, swatches, type Material, type Swatch } from './model';
import { grades, type Grade } from './looks';
import { Library, tintSphere, type Tile } from './Library';
import { finishGrade, removeFinish, saveFinish, useShelf } from './collection';
import s from './Library.module.css';

export const names = [...recipes, ...swatches];
const categories: Record<Recipe | Swatch, string> = {
  Patina: 'Metal',
  Porcelain: 'Ceramic',
  'Solar silk': 'Textile',
  Rosewood: 'Natural',
  'Sea glass': 'Glass',
  'Ember brick': 'Natural',
  Linen: 'Textile',
  'Gilt carbon': 'Metal',
  Aurora: 'Light',
  Ink: 'Graphic',
  Denim: 'Textile',
  Copper: 'Metal',
  Limestone: 'Natural',
  Check: 'Graphic',
  Neon: 'Light',
  Ceramic: 'Ceramic',
};
const preview = (m: Material, l: Layer, sc: Scene, f: number) => (el: HTMLCanvasElement) =>
  materialPreview(el, { ...m, size: 128 }, l, sc, f);
export function MapsLibrary({
  l,
  sc,
  f,
  assign,
  material,
  back,
  sample,
}: {
  l: Layer;
  sc: Scene;
  f: number;
  material?: Material;
  back?: () => void;
  sample?: () => void;
  assign: (l: Layer, m: Material, fresh?: boolean) => void;
}) {
  const list = useEditor((s) => s.project.materials);
  const [name, rename] = useState('');
  // A shelf samples the frame when opened. It doesn't re-evaluate hundreds
  // of project thumbnails on each animation tick while browsing.
  const [frame] = useState(f);
  const tiles = useMemo(() => {
    const presets: Tile[] = names.map((title) => {
      const m = layered(title);
      const tags = ids
        .filter((k) => m.maps[k].enabled)
        .map((k) => m.maps[k].src)
        .join(' ');
      return {
        title,
        key: '2D:' + title,
        family: categories[title],
        kind: 'recipe',
        tags,
        info: categories[title] + (m.maps.base.layers?.length ? ' · Layered' : ' · Classic'),
        action: 'Create ' + title + ' material',
        paint: preview(m, l, sc, frame),
        choose: () => {
          assign(l, layered(title), true);
          back?.();
        },
      };
    });
    const project: Tile[] = (list ?? []).map((m) => ({
      title: m.name,
      key: 'project:' + m.id,
      family: 'Project',
      kind: 'project',
      custom: true,
      info: 'Project · ' + m.size + ' px',
      assigned: m.id === material?.id,
      action: 'Assign ' + m.name,
      paint: preview(m, l, sc, frame),
      choose: () => {
        if (m.id !== material?.id) assign(l, m);
        back?.();
      },
    }));
    return [...project, ...presets];
  }, [list, material?.id, frame, l, sc, assign, back]);
  function save() {
    if (!material || !name.trim() || l.lock) return;
    if ((workingProject().materials?.length ?? 0) >= 256) return say('The material library is full', 'Info');
    const m = { ...copy(material), name: name.trim(), id: uid() };
    mutate(
      () => {
        (workingProject().materials ??= []).push(m);
      },
      'Saved ' + m.name + ' · Project materials'
    );
    rename('');
  }
  return (
    <Library
      tiles={tiles}
      personal="Project"
      hint="Presets create a material. Project swatches share one."
      back={back}
      tools={
        material ? (
          <>
            <input
              type="text"
              aria-label="Material copy name"
              value={name}
              maxLength={96}
              placeholder="Name a copy"
              onChange={(e) => rename(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') save();
              }}
            />
            <button
              type="button"
              className={s.save}
              {...tip('Save copy to project|Keep the current assignment')}
              onClick={save}
              disabled={l.lock || !name.trim()}
            >
              <Icon name="CopyPlus" size={14} />
              Save copy
            </button>
            <span>Stores an independent copy without reassigning.</span>
          </>
        ) : (
          <>
            <button type="button" className={s.save} onClick={sample}>
              <Icon name="Plus" size={14} />
              Create fabric sample
            </button>
            <span>Or choose a material above to start on {l.name.slice(0, 36)}.</span>
          </>
        )
      }
    />
  );
}
function family(p: Grade['params']) {
  if (Number(p.glow)) return 'Light';
  if (Number(p.sheen)) return 'Textile';
  if (Number(p.metallic) >= 60) return 'Metal';
  if (Number(p.transmit) >= 30) return 'Glass';
  return Number(p.coat) > 30 ? 'Glazed' : 'Matte';
}
export function FinishLibrary({
  n,
  pick,
  back,
}: {
  n: GraphNode;
  pick: (g: Grade) => void;
  back: () => void;
}) {
  const [name, rename] = useState('');
  const personal = useShelf((s) => s.custom);
  const exists = personal.some((t) => t.name === name.trim());
  const grade = finishGrade(name, n.values);
  function save() {
    if (!grade) return;
    if (!exists && personal.length >= 64) return say('Remove a saved finish first.', 'Info');
    say(saveFinish(grade) ? 'Finish saved on this device' : 'Finish saved for this session');
    rename('');
  }
  const tiles: Tile[] = [...personal, ...grades].map((t) => {
    const custom = personal.includes(t);
    const group = family(t.params);
    return {
      key: (custom ? 'custom:' : '3D:') + t.name,
      title: t.name,
      kind: 'grade',
      family: custom ? 'Personal' : group,
      custom,
      tags: group,
      info: (custom ? 'Personal' : group) + ' · ' + Math.round(Number(t.params.roughness ?? 52)) + '% rough',
      action: 'Use ' + t.name + ' finish',
      paint: (c) => tintSphere(c, t),
      choose: () => pick(t),
      remove: custom ? () => removeFinish(t.name) : undefined,
    };
  });
  return (
    <Library
      tiles={tiles}
      personal="Personal"
      hint="Finishes change shader values, not connected maps."
      back={back}
      tools={
        <>
          <input
            type="text"
            aria-label="Finish preset name"
            value={name}
            placeholder="Name this finish"
            maxLength={48}
            onChange={(e) => rename(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !exists) save();
            }}
          />
          <button
            type="button"
            className={s.save}
            {...tip(
              (exists ? 'Update finish' : 'Save finish') + '|Save current shader values on this device'
            )}
            onClick={save}
            disabled={!grade}
          >
            <Icon name="Save" size={14} />
            {exists ? 'Update' : 'Save finish'}
          </button>
          <span>Device preset · Values only, no maps or wires.</span>
        </>
      }
    />
  );
}
