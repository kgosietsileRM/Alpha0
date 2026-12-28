import { Icon, tip } from '@/components/controls';
import { confirmDialog, inputDialog } from '@/components/Fields';
import { defaultsFor, newUnit } from '@/reel/specs';
import type { Settings } from '@/reel/types';
import { tools, type StudioKind } from './catalog';
import { usePatches, writePatches } from './presetBank';
import { Select } from '@/components/FormControls';
import s from './Studio.module.css';

interface Props {
  kind: StudioKind;
  values: Settings;
  apply: (patch: Settings) => void;
  disabled: boolean;
}
export function Patches({ kind, values, apply, disabled }: Props) {
  const spec = tools[kind],
    defaults = defaultsFor(kind),
    patches = usePatches((st) => st[spec.type]);
  const own = patches.filter((p) => p.rack[0].kind === kind);
  const matches = (p: Settings) => Object.keys(values).every((k) => values[k] === (p[k] ?? defaults[k]));
  const personal = own.find((p) => matches(p.rack[0].settings!));
  const chosen = personal
    ? 'saved:' + personal.name
    : (Object.entries({ Default: defaults, ...spec.programs }).find(([, v]) => matches(v))?.[0] ?? '');
  function load(name: string) {
    const saved = own.find((p) => 'saved:' + p.name === name);
    apply({ ...defaults, ...(saved ? saved.rack[0].settings : spec.programs[name]) });
  }
  function save() {
    inputDialog(
      'Save effect settings',
      'Preset name',
      personal?.name ?? spec.title + ' preset',
      (text) => {
        const name = text.trim();
        if (!name) return;
        const next = () => {
          const u = { ...newUnit(kind), slot: 0, settings: { ...values } };
          writePatches(spec.type, [
            { name, rack: [u] },
            ...patches.filter((p) => p.name !== name || p.rack[0].kind !== kind),
          ]);
        };
        if (own.some((p) => p.name === name))
          queueMicrotask(() =>
            confirmDialog('Replace preset?', `Replace “${name}” with these settings?`, 'Replace', next)
          );
        else next();
      },
      { ok: 'Save', attrs: { maxLength: 42 } }
    );
  }
  return (
    <>
      <label>
        <Icon name="Sparkles" size={13} />
        <Select
          className={s.fieldSelect}
          ariaLabel="Effect preset"
          value={chosen}
          disabled={disabled}
          onChange={load}
          options={[
            { value: '', label: 'Custom', disabled: true },
            { value: 'Default', label: 'Default' },
            ...Object.keys(spec.programs).map((name) => ({ value: name, label: name })),
            ...own.map((p) => ({ value: 'saved:' + p.name, label: p.name })),
          ]}
        />
      </label>
      <button
        type="button"
        {...tip('Save effect settings|Keep a named preset on this device')}
        onClick={save}
      >
        <Icon name="Save" size={13} />
      </button>
      {personal && (
        <button
          type="button"
          {...tip('Delete saved preset')}
          onClick={() =>
            confirmDialog(
              'Delete preset?',
              `Remove “${personal.name}” from this device? Applied settings stay in the project.`,
              'Delete',
              () =>
                writePatches(
                  spec.type,
                  patches.filter((p) => p !== personal)
                )
            )
          }
        >
          <Icon name="Trash2" size={13} />
        </button>
      )}
      <button
        type="button"
        disabled={disabled}
        {...tip('Reset effect parameters')}
        onClick={() => apply(defaults)}
      >
        <Icon name="RotateCcw" size={13} />
      </button>
    </>
  );
}
