import { useState } from 'react';
import { Icon } from './controls';
import { ColorField, TextInput } from './FormControls';
import {
  addUserPreset,
  allPresets,
  isHexColor,
  normalizeColors,
  projectPresetsOf,
  removeUserPreset,
  type StylePreset,
} from '@/fx/stylePresets';
import type { Project } from '@/model/types';
import s from './Swatches.module.css';

/** A flat grid of pickable colors. */
export function SwatchGrid({
  colors,
  value,
  onPick,
  label = 'colors',
}: {
  colors: string[];
  value?: string;
  onPick: (c: string) => void;
  label?: string;
}) {
  const clean = [...new Set(normalizeColors(colors).map((c) => c.toLowerCase()))];
  if (!clean.length) return null;
  return (
    <div className={s.grid} role="group" aria-label={label}>
      {clean.map((c) => (
        <button
          key={c}
          type="button"
          aria-label={'Use ' + c.toUpperCase()}
          aria-pressed={value?.toLowerCase() === c}
          title={c.toUpperCase()}
          style={{ backgroundColor: c }}
          onClick={() => onPick(c)}
        />
      ))}
    </div>
  );
}

const tierLabel = { predefined: 'Predefined', project: 'This project', user: 'Your presets' } as const;

/** Swatches and style presets in all three forms: shipped predefined
 * palettes, palettes saved inside the project, and the device's own user
 * library. Picking any swatch applies it; new palettes can be composed from
 * custom colors and saved to either library. */
export function StylePresets({
  project,
  onPick,
  onSaveProject,
}: {
  project?: Project;
  onPick: (color: string) => void;
  onSaveProject?: (preset: StylePreset) => void;
}) {
  const [, setVersion] = useState(0);
  const bump = () => setVersion((v) => v + 1);
  const [name, setName] = useState('');
  const [draft, setDraft] = useState<string[]>(['#e94f64', '#ff8c42', '#ffd23f', '#2fb3a3', '#157a8c', '#0b3d5c']);
  const presets = allPresets(project?.stylePresets);
  const tiers: StylePreset['source'][] = ['predefined', 'project', 'user'];
  const save = (where: 'user' | 'project') => {
    const colors = normalizeColors(draft);
    if (!name.trim() || !colors.length) return;
    if (where === 'user') {
      addUserPreset(name, colors);
      bump();
    } else {
      onSaveProject?.({
        id: 'proj-' + Math.random().toString(36).slice(2, 10),
        name: name.trim().slice(0, 48),
        colors,
        source: 'project',
      });
    }
    setName('');
  };
  return (
    <div className={s.box}>
      {tiers.map((tier) => {
        const list = presets.filter((p) => p.source === tier);
        if (!list.length) return null;
        return (
          <div key={tier} className={s.tier}>
            <div className={s.tierTitle}>{tierLabel[tier]}</div>
            {list.map((p) => (
              <div key={p.id} className={s.preset}>
                <span className={s.presetName} title={p.name}>
                  {p.name}
                </span>
                <div className={s.row}>
                  {p.colors.map((c) => (
                    <button
                      key={c}
                      type="button"
                      aria-label={`Use ${c.toUpperCase()} from ${p.name}`}
                      title={c.toUpperCase()}
                      style={{ backgroundColor: c }}
                      onClick={() => onPick(c.toLowerCase())}
                    />
                  ))}
                </div>
                {p.source === 'user' && (
                  <button
                    type="button"
                    className={s.remove}
                    aria-label={'Delete preset ' + p.name}
                    onClick={() => {
                      removeUserPreset(p.id);
                      bump();
                    }}
                  >
                    <Icon name="Trash2" size={12} />
                  </button>
                )}
              </div>
            ))}
          </div>
        );
      })}
      <div className={s.compose}>
        <div className={s.tierTitle}>Compose a palette</div>
        <div className={s.draftRow}>
          {draft.map((c, i) => (
            <ColorField
              key={i}
              value={c}
              ariaLabel={'Palette color ' + (i + 1)}
              onChange={(v) => setDraft(draft.map((x, j) => (j === i ? v : x)))}
            />
          ))}
        </div>
        <div className={s.draftRow}>
          <TextInput
            value={name}
            onChange={setName}
            placeholder="Palette name"
            ariaLabel="Palette name"
            maxLength={48}
          />
          <button type="button" className="btn" disabled={!name.trim()} onClick={() => save('user')}>
            <Icon name="Save" size={13} /> Save to my presets
          </button>
          {onSaveProject && (
            <button type="button" className="btn" disabled={!name.trim()} onClick={() => save('project')}>
              <Icon name="FolderPlus" size={13} /> Save to project
            </button>
          )}
        </div>
        <SwatchGrid colors={draft} label="Palette preview" onPick={onPick} />
        {void projectPresetsOf}
        {void isHexColor}
      </div>
    </div>
  );
}
