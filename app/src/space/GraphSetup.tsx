import { stageLinks, type StageLink } from './stageLink';
import { useState } from 'react';
import { modal } from '@/app/overlays';
import { closeDrawer } from '@/app/workspace';
import { register, run } from '@/commands/registry';
import { help } from '@/components/Fields';
import { Icon } from '@/components/controls';
import type { Layer, Scene } from '@/model/types';
import {
  buildSpatialGraph,
  eligibleSources,
  spatialPresets,
  spatialRecipeInfo,
  type SpatialRecipe,
} from '@/nodes/spatialBuilder';
import { scene } from '@/state/access';
import { patchUI, readUI, selectLayer } from '@/state/editor';
import { mutate } from '@/state/history';
import { canCard, modes, type RenderMode } from './data';
import { ScenePreview, Slider } from './StudioDialogs';
import { update } from './work';
import s from './Dialog.module.css';
import { Select, TextInput } from '@/components/FormControls';

function Setup({ sc, list, choices }: { sc: Scene; list: Layer[]; choices: SpatialRecipe[] }) {
  const [kind, choose] = useState(choices[0]),
    [chosen, render] = useState<RenderMode | 'Scene settings'>();
  const custom = chosen ?? (kind === 'relay3' ? 'Cinematic' : 'Scene settings');
  const [f, scrub] = useState(readUI().frame);
  const [name, rename] = useState<string>();
  const [rig, pick] = useState<StageLink>();
  const stage = rig ?? (kind === 'selection' ? 'Timeline rig' : 'Independent');
  const [title, icon, description] = spatialRecipeInfo(kind);
  const own = kind === 'planes' || kind === 'selection' || kind === 'ring';
  return (
    <div className={s.split}>
      <div className={s.column}>
        <label className={s.opt}>
          Starting graph
          <Select
            name="kind"
            ariaLabel="Starting graph"
            value={kind}
            onChange={(v) => choose(v as SpatialRecipe)}
            options={choices.map((k) => ({ value: k, label: spatialRecipeInfo(k)[0] }))}
          />
        </label>
        <div className={s.hint}>
          <Icon name={icon} size={15} />
          {description}
        </div>
        <label className={s.opt}>
          Graph name
          <TextInput
            name="name"
            maxLength={66}
            value={name ?? title}
            placeholder={title}
            onChange={(v) => rename(v || '')}
            onBlur={() => {
              if (!name?.trim()) rename(undefined);
            }}
          />
        </label>
        <label className={s.opt}>
          Render 3D mode
          <Select
            name="mode"
            ariaLabel="Render 3D mode"
            value={custom}
            onChange={(v) => render(v as RenderMode)}
            options={['Scene settings', ...modes].map((m) => ({ value: m, label: m }))}
          />
        </label>
        <label className={s.opt}>
          Stage
          <Select
            name="stage"
            ariaLabel="Stage"
            value={stage}
            onChange={(v) => pick(v as StageLink)}
            options={stageLinks.map((m) => ({ value: m, label: m }))}
          />
        </label>
        {stage !== 'Independent' &&
          help(
            'Use scene ' +
              (stage === 'Timeline camera'
                ? 'cameras'
                : stage === 'Timeline lighting'
                  ? 'lights and sky'
                  : 'cameras, lights and sky') +
              ' when available. Keep connected nodes as a fallback.'
          )}
      </div>
      <div className={s.column}>
        <div className={s.heading}>Composition preview</div>
        <ScenePreview
          sc={sc}
          frame={f}
          prepare={() => {
            const draft = { ...sc, layers: sc.layers.map((l) => ({ ...l })) };
            buildSpatialGraph(draft, kind, list, title, custom, stage);
            return draft;
          }}
          caption={title}
        />
        <Slider label="Preview frame" change={scrub} max={sc.n - 1} value={f} />
        {list.length > 48 && <div className={s.warn}>Select at most 48 layers to build a member graph.</div>}
        {own ? (
          <div className={s.warn}>
            Moves {list.length} unlocked {list.length === 1 ? 'source' : 'sources'} into a new group.{' '}
            {list
              .slice(0, 3)
              .map((l) => l.name)
              .join(' · ')}
            {list.length > 3 ? '…' : ''}
          </div>
        ) : (
          help('Adds a new editable graph above the existing timeline. No layers are replaced.')
        )}
        {help('Select a node to adjust it. N toggles Node Properties.')}
      </div>
    </div>
  );
}
register({
  'space-graph': () => {
    const sc = scene(),
      list = eligibleSources(sc, readUI().sel),
      choices: SpatialRecipe[] = [...spatialPresets];
    if (list.length > 0 && list.length <= 48) {
      choices.unshift('selection');
      if (list.every((l) => canCard(l)) && list.length > 1) choices.unshift('planes');
      if (list.length === 1 && ['Model', 'Block'].includes(list[0].space?.role || '') && !list[0].parent)
        choices.splice(1, 0, 'ring');
    }
    modal('Build 3D node graph', <Setup sc={sc} list={list} choices={choices} />, {
      width: 688,
      icon: 'Workflow',
      ok: 'Build graph',
      submit: (v) => {
        if (!choices.some((x) => x === v.kind)) return false;
        mutate(() => {
          const group = buildSpatialGraph(
            sc,
            v.kind as SpatialRecipe,
            list,
            v.name.trim(),
            v.mode as RenderMode,
            v.stage as StageLink
          );
          selectLayer(group.id);
          patchUI({
            nodeOwner: group.id,
            spaceOpen: true,
            tool: 'select',
            lib: 'scene',
            assetQ: '',
            layerFilter: 'all',
            searching: false,
          });
          update({ filter: 'All objects', isolate: [] });
        });
        closeDrawer();
        run('open-nodes', readUI().sel[0]);
      },
    });
  },
});
