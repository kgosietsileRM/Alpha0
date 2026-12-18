import { stageLinks, type StageLink } from './stageLink';
import { useState } from 'react';
import { modal } from '@/app/overlays';
import { closeDrawer } from '@/app/workspace';
import { register, run } from '@/commands/registry';
import { help, Options } from '@/components/Fields';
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
          <select name="kind" value={kind} onChange={(e) => choose(e.currentTarget.value as SpatialRecipe)}>
            {choices.map((k) => (
              <option value={k} key={k}>
                {spatialRecipeInfo(k)[0]}
              </option>
            ))}
          </select>
        </label>
        <div className={s.hint}>
          <Icon name={icon} size={15} />
          {description}
        </div>
        <label className={s.opt}>
          Graph name
          <input
            name="name"
            maxLength={66}
            value={name ?? title}
            placeholder={title}
            onChange={(e) => rename(e.currentTarget.value || '')}
            onBlur={() => {
              if (!name?.trim()) rename(undefined);
            }}
          />
        </label>
        <label className={s.opt}>
          Render 3D mode
          <select name="mode" value={custom} onChange={(e) => render(e.currentTarget.value as RenderMode)}>
            <Options list={['Scene settings', ...modes]} />
          </select>
        </label>
        <label className={s.opt}>
          Stage
          <select name="stage" value={stage} onChange={(e) => pick(e.currentTarget.value as StageLink)}>
            <Options list={[...stageLinks]} />
          </select>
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
