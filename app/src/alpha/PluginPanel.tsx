import { useRef, useState } from 'react';
import { Icon } from '@/components/controls';
import { run } from '@/commands/registry';
import { closeDialog, modal } from '@/app/overlays';
import {
  executePluginEvent,
  validatePlugin,
  type PluginPackage,
  type PluginNode,
  type PluginAction,
} from './plugins';
import { dataReader } from './pluginData';
import s from './PluginPanel.module.css';
import { Checkbox, Range, TextInput } from '@/components/FormControls';

export function PluginPanel({
  plugin,
  demo = false,
  controlled,
  onToggle,
  disabledToggles,
  closeOnAction = true,
  numbers,
  onNumber,
  onNumberFinish,
  onNumberCancel,
  onDemoActions,
}: {
  plugin: PluginPackage;
  demo?: boolean;
  controlled?: Record<string, boolean>;
  onToggle?: (id: string, value: boolean) => void;
  disabledToggles?: Set<string>;
  closeOnAction?: boolean;
  numbers?: Record<string, number>;
  onNumber?: (id: string, value: number) => void;
  onNumberFinish?: () => void;
  onNumberCancel?: () => void;
  onDemoActions?: (actions: PluginAction[]) => void;
}) {
  const [values, setValues] = useState<Record<string, boolean>>({});
  const [numberValues, setNumberValues] = useState<Record<string, number>>({});
  const [variableValues, setVariableValues] = useState<Record<string, number | boolean | string>>(() =>
    Object.create(null)
  );
  const variableRef = useRef(variableValues);
  const defaults: Record<string, number | boolean | string> = Object.create(null);
  if (plugin.alpha0Plugin === 3) for (const v of plugin.workspace?.variables ?? []) defaults[v.id] = v.value;
  const allNumbers = { ...numberValues, ...numbers };
  const allToggles = { ...values, ...controlled };
  const data =
    plugin.alpha0Plugin === 3
      ? dataReader(plugin, allToggles, allNumbers, variableValues, defaults)
      : undefined;
  function trigger(
    id: string,
    currentValues: Record<string, boolean>,
    close = false,
    currentNumbers = allNumbers
  ) {
    const outcome = executePluginEvent(plugin, id, currentValues, currentNumbers, variableRef.current);
    const actions = outcome.actions;
    variableRef.current = outcome.variables;
    setVariableValues(outcome.variables);
    if (demo) onDemoActions?.(actions);
    else if (actions.length) {
      if (close && closeOnAction) closeDialog();
      for (const action of actions) run(action);
    }
  }
  const layoutLinks = plugin.alpha0Plugin === 3 ? (plugin.layoutLinks ?? []) : [];
  const children = (parent: string) =>
    plugin.nodes.filter((node) =>
      layoutLinks.some((link) => link.parent === parent && link.child === node.id)
    );
  const label = (node: PluginNode) => String(data?.input(node.id, 'text', node.text) ?? node.text);
  const renderNode = (node: PluginNode): React.ReactNode =>
    data && data.input(node.id, 'visible', true) === false ? null : node.kind === 'row' ||
      node.kind === 'column' ? (
      <div
        key={node.id}
        className={node.kind === 'row' ? s.row : s.column}
        data-panel-container={node.kind}
        aria-label={label(node) || undefined}
      >
        {children(node.id).map(renderNode)}
      </div>
    ) : node.kind === 'heading' ? (
      <h3 key={node.id}>{label(node)}</h3>
    ) : node.kind === 'text' ? (
      <p key={node.id}>{label(node)}</p>
    ) : node.kind === 'toggle' ? (
      <label key={node.id} className={s.toggle}>
        <Checkbox
          ariaLabel={label(node)}
          checked={controlled?.[node.id] ?? values[node.id] ?? node.initial === true}
          disabled={disabledToggles?.has(node.id)}
          onChange={(checked) => {
            setValues((old) => ({ ...old, [node.id]: checked }));
            onToggle?.(node.id, checked);
            trigger(node.id, { ...values, ...controlled, [node.id]: checked });
          }}
        />
        {label(node)}
      </label>
    ) : node.kind === 'slider' || node.kind === 'numberField' ? (
      <label key={node.id} className={s.slider}>
        <span>{label(node)}</span>
        {node.kind === 'slider' ? (
          <Range
            ariaLabel={label(node)}
            onPointerUp={onNumberFinish}
            onBlur={onNumberFinish}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                onNumberCancel?.();
                return true;
              }
              if (e.key === 'Enter') {
                onNumberFinish?.();
                return true;
              }
            }}
            min={node.min ?? 0}
            max={node.max ?? 100}
            step={node.step}
            disabled={disabledToggles?.has(node.id)}
            value={
              numbers?.[node.id] ??
              numberValues[node.id] ??
              (typeof node.initial === 'number' ? node.initial : 0)
            }
            onChange={(value) => {
              const bounded = Math.max(node.min ?? -1e6, Math.min(node.max ?? 1e6, value));
              setNumberValues((old) => ({ ...old, [node.id]: bounded }));
              onNumber?.(node.id, bounded);
              trigger(node.id, { ...values, ...controlled }, false, { ...allNumbers, [node.id]: bounded });
            }}
          />
        ) : (
          <TextInput
            type="number"
            ariaLabel={label(node)}
            onBlur={onNumberFinish}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                onNumberCancel?.();
              } else if (e.key === 'Enter') onNumberFinish?.();
            }}
            min={node.min}
            max={node.max}
            step={node.step}
            disabled={disabledToggles?.has(node.id)}
            value={String(
              numbers?.[node.id] ??
                numberValues[node.id] ??
                (typeof node.initial === 'number' ? node.initial : 0)
            )}
            onChange={(v) => {
              if (!v.trim()) return;
              const value = Number(v);
              if (!Number.isFinite(value)) return;
              const bounded = Math.max(node.min ?? -1e6, Math.min(node.max ?? 1e6, value));
              setNumberValues((old) => ({ ...old, [node.id]: bounded }));
              onNumber?.(node.id, bounded);
              trigger(node.id, { ...values, ...controlled }, false, { ...allNumbers, [node.id]: bounded });
            }}
          />
        )}
        <output>{numbers?.[node.id] ?? numberValues[node.id] ?? node.initial}</output>
      </label>
    ) : (
      <button
        key={node.id}
        className="button"
        type="button"
        onClick={() => {
          trigger(node.id, { ...values, ...controlled }, true);
        }}
      >
        <Icon name="MousePointer2" size={14} />
        {label(node)}
      </button>
    );
  return (
    <div className={s.render} data-plugin-panel="">
      {plugin.nodes.filter((node) => !layoutLinks.some((link) => link.child === node.id)).map(renderNode)}
    </div>
  );
}
export function openPlugin(plugin: PluginPackage) {
  const safe = validatePlugin(plugin);
  modal(safe.name, <PluginPanel plugin={safe} />, {
    width: 450,
    nofooter: true,
    keepPlaying: true,
    icon: 'Blocks',
  });
}
