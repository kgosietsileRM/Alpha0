import { makeExample, bindPuppet } from '@/puppet/examples';
import { pop } from '@/app/overlays';
import { at } from '@/commands/menus';
import { run } from '@/commands/registry';
import { val } from '@/model/interpolate';
import { registerArtwork } from '@/engine/compositor';
import { makePals } from './pals';
import { enterScene, addCompAsset } from '@/commands/forms';
import { setMode } from '@/timeline/viewport';
import { closeDrawer } from '@/app/workspace';
import { modal, say } from '@/app/overlays';
import { confirmDialog, field, help } from '@/components/Fields';
import { layerFromMedia, shiftLayer } from '@/commands/edit';
import { register } from '@/commands/registry';
import { pad } from '@/model/math';
import { prop } from '@/model/tracks';
import type { AssetControl, Scene } from '@/model/types';
import { cur, scene, L } from '@/state/access';
import { selectLayer, patchUI, workingProject, readUI, resetSelection } from '@/state/editor';
import { mutate, assertEditable } from '@/state/history';
import { scrollToLayer } from '@/timeline/viewport';
import { drawingOwner } from './context';
import { isGraph, ownerOf } from '@/nodes/graph';
import { ControlDesigner } from './ControlDesigner';
import {
  convertGroup,
  convertNodeGroup,
  conversionProblem,
  linked,
  sourceLayers,
  channelsFor,
  updateControl,
  validDefinitions,
  MAX_CONTROLS,
} from './assets';

function controlDialog(source: Scene, key: string) {
  const defs = source?.character?.controls;
  if (!defs || !sourceLayers(source).length) return say('Add artwork to the asset first', 'Info');
  const previous = defs.find((d) => d.key === key);
  if (!previous && defs.length >= MAX_CONTROLS) return say('This asset already has 48 controls', 'Info');
  const count = linked(workingProject(), source).length;
  modal(
    previous ? 'Edit asset property' : 'New asset property',
    <ControlDesigner
      source={source}
      count={count}
      previous={previous}
      others={defs.filter((t) => t.key !== key)}
    />,
    {
      width: 488,
      icon: 'SlidersHorizontal',
      ok: previous ? 'Update property' : 'Add property',
      submit: (v) => {
        const d = JSON.parse(v.definition) as AssetControl;
        d.name = d.name.trim();
        for (const state of d.states) {
          state.label = state.label.trim();
          state.ids = state.ids.filter((id) => !!L(id, source));
        }
        if (d.graphOnly) {
          delete d.target;
          for (const state of d.states) state.ids = [];
        }
        if (d.when && !defs.some((t) => t.key === d.when!.property)) delete d.when;
        d.actions = (d.actions ?? [])
          .filter((a) => defs.some((t) => t.key === a.property))
          .map((a) => ({
            ...a,
            show: (a.show ?? []).filter((id) => !!L(id, source)),
            hide: (a.hide ?? []).filter((id) => !!L(id, source)),
            ...(a.target && !L(a.target.id, source) ? { target: undefined as never } : {}),
          }))
          .filter((a) => a.show?.length || a.hide?.length || a.target);
        const warn = (text: string) => {
          say(text, 'Info');
          return false;
        };
        if (!d.name || defs.some((t) => t.key !== key && t.name.toLowerCase() === d.name.toLowerCase()))
          return warn('Use a unique property name');
        if (d.kind === 'Slider') {
          const target = L(d.target?.id, source);
          if (
            !d.graphOnly &&
            (!d.target || !target || !channelsFor(target).some(([k]) => k === d.target?.channel))
          )
            return warn('Choose a child property');
          if (d.min >= d.max || d.initial < d.min || d.initial > d.max)
            return warn('Check the range and default value');
          if (
            !d.graphOnly &&
            target &&
            defs.some(
              (c) =>
                c.key !== key &&
                !c.graphOnly &&
                c.target?.id === target.id &&
                c.target.channel === d.target?.channel
            )
          )
            return warn('Another slider already drives this channel');
        } else {
          if (!d.graphOnly && !d.states.some((s) => s.ids.length > 0))
            return warn('Choose at least one layer');
          if (
            d.states.some((s) => !s.label) ||
            new Set(d.states.map((s) => s.label.toLowerCase())).size !== d.states.length
          )
            return warn('Give each state a different name');
        }
        if (!validDefinitions([...defs.filter((item) => item.key !== key), d]))
          return warn('Check your property settings and avoid circular conditions');
        mutate(
          () => {
            updateControl(
              workingProject(),
              source,
              d.key,
              d,
              readUI().frame,
              v.slots ? JSON.parse(v.slots) : undefined
            );
            if (cur()?.child === source.id) {
              resetSelection();
              const p = d.animate ? d.key : 'x';
              patchUI({
                section: 'character',
                rightOpen: true,
                prop: p,
                graph: { ...readUI().graph, channels: [p] },
              });
            }
          },
          `${d.name} · ${count} linked ${count === 1 ? 'instance' : 'instances'}`
        );
      },
    }
  );
}
register({
  'rig-examples': (_, el) =>
    pop(at(el), [
      '2D rig examples',
      ['Rook · walk cycle', 'rig-example', 'PersonStanding', '', 'walk'],
      ['Saffron · painted puppet', 'rig-example', 'Brush', '', 'fish'],
      ['Relay · magnetic arm', 'rig-example', 'Magnet', '', 'arm'],
    ]),
  'rig-example': (name) => {
    const { sc, l, b } = makeExample(name);
    mutate(() => {
      workingProject().scenes[sc.id] = sc;
      addCompAsset(sc);
      enterScene(sc.id);
      setMode('timeline');
      selectLayer(l.id);
      if (name === 'fish') bindPuppet(sc, l, b);
      patchUI({
        section: 'bone2',
        rightOpen: true,
        uiMode: 'studio',
        spaceOpen: false,
        tool: 'select',
        lib: 'assets',
        assetQ: '',
      });
      closeDrawer();
    }, sc.name);
    if (scene().id === sc.id) {
      run('rig-toggle', l.id);
      run('rig-pick', b.id);
      run('rig-tool', name === 'fish' ? 'weights' : 'reach');
    }
  },
  'pocket-pals': () => {
    mutate(() => {
      const { sc, lead, asset } = makePals(workingProject());
      addCompAsset(sc);
      enterScene(sc.id);
      setMode('timeline');
      selectLayer(lead.id);
      patchUI({
        lib: 'assets',
        leftOpen: true,
        rightOpen: true,
        section: 'character',
        assetQ: '',
        asset: asset.id,
        uiMode: 'studio',
        spaceOpen: false,
        tool: 'select',
        rigLayer: undefined,
      });
      closeDrawer();
    }, 'Pocket pals · Two linked characters');
  },
  'asset-create': (v) => {
    const sc = scene(),
      group = drawingOwner(sc, L(v) || cur());
    if (!group) {
      // A Node Graph layer group converts as a node asset instead.
      const picked = L(v) || cur(),
        nodeGroup = isGraph(picked) ? picked : ownerOf(sc, picked?.id);
      if (nodeGroup?.nodeGraph) return run('node-asset-create', v);
      return say('Select a draw group', 'Info');
    }
    const issue = conversionProblem(sc, group);
    if (issue) return say(issue, 'Info');
    modal(
      'Convert to asset',
      <>
        {field('Asset name', 'name', group.name, 'text', { focus: true, required: true, maxLength: 64 })}
        {help(
          'Move this draw group into an editable source and replace it here with a linked instance. Each copy has its own transform, controls and animation.'
        )}
      </>,
      {
        icon: 'PackageOpen',
        ok: 'Create asset',
        submit: ({ name }) => {
          if (!name.trim()) return false;
          mutate(() => {
            const { instance, asset } = convertGroup(workingProject(), sc, group, name.trim(), shiftLayer);
            registerArtwork(instance, sc, readUI().frame);
            selectLayer(instance.id);
            patchUI({
              lib: 'assets',
              assetQ: '',
              asset: asset.id,
              section: 'character',
              leftOpen: true,
              rightOpen: true,
              tool: 'select',
              rigLayer: undefined,
              spaceOpen: false,
            });
          }, 'Linked asset created');
          scrollToLayer(cur()!.id);
          closeDrawer();
        },
      }
    );
  },
  'node-asset-create': (v) => {
    const sc = scene(),
      picked = L(v) || cur(),
      group = isGraph(picked) ? picked : ownerOf(sc, picked?.id);
    if (!group) return say('Select a Node Graph layer first', 'Info');
    const issue = conversionProblem(sc, group);
    if (issue) return say(issue, 'Info');
    modal(
      'Convert node graph to asset',
      <>
        {field('Asset name', 'name', group.name, 'text', { focus: true, required: true, maxLength: 64 })}
        {help(
          'The graph and its member layers become an editable source. This layer stays as a linked instance; add properties on it and wire them inside the graph from Node Asset Properties. The processed result leaves through Node Asset Output.'
        )}
      </>,
      {
        icon: 'Workflow',
        ok: 'Create node asset',
        submit: ({ name }) => {
          if (!name.trim()) return false;
          mutate(() => {
            const { instance, asset } = convertNodeGroup(
              workingProject(),
              sc,
              group,
              name.trim(),
              shiftLayer
            );
            registerArtwork(instance, sc, readUI().frame);
            selectLayer(instance.id);
            patchUI({
              lib: 'assets',
              assetQ: '',
              asset: asset.id,
              section: 'character',
              leftOpen: true,
              rightOpen: true,
              tool: 'select',
              rigLayer: undefined,
              spaceOpen: false,
            });
          }, 'Node asset created');
          scrollToLayer(cur()!.id);
          closeDrawer();
        },
      }
    );
  },
  'asset-control': (key) => {
    const l = cur();
    if (!l?.child || !assertEditable(l)) return;
    controlDialog(workingProject().scenes[l.child], key);
  },
  'source-control': (key) => controlDialog(scene(), key),
  'asset-control-remove': (k) => {
    const l = cur(),
      source = workingProject().scenes[l?.child || ''],
      d = source?.character?.controls.find((c) => c.key === k);
    if (!d || !assertEditable(l)) return;
    confirmDialog(
      'Remove ' + d.name + '?',
      'This removes the shared property and its animation on every linked instance. Artwork is kept.',
      'Remove',
      () =>
        mutate(() => {
          updateControl(workingProject(), source, k, undefined, readUI().frame);
          resetSelection();
          patchUI({ prop: 'x', graph: { ...readUI().graph, channels: ['x'] } });
        })
    );
  },
  'asset-copy': () => {
    const l = cur(),
      sc = scene(),
      p = workingProject();
    if (!l?.child || !p.scenes[l.child]?.character) return;
    const asset = p.media.find((m) => m.scene === l.child);
    if (!asset) return;
    mutate(() => {
      const copy = layerFromMedia(asset, readUI().frame, l.id);
      copy.name = asset.name + ' ' + pad(sc.layers.filter((a) => a.child === l.child).length);
      const x = prop(copy, 'x'),
        step = Math.min(sc.w * 0.22, 260);
      x.v = val(l, 'x') + step;
      if (x.v > sc.w * 0.92) x.v = Math.max(sc.w * 0.08, val(l, 'x') - step * 2);
      prop(copy, 'y').v = val(l, 'y');
      patchUI({ section: 'character', rightOpen: true, tool: 'select' });
    }, 'Linked instance added');
    scrollToLayer(cur()!.id);
    closeDrawer();
  },
});
