import { TextureInput, useDraftTextures } from './DraftTextures';
import { directXNormal, textureSetup } from '@/nodes/textures';
import { MiniSphere } from './Library';
import { FinishLibrary } from './Shelves';
import { useState, useMemo, useLayoutEffect, type ReactNode } from 'react';
import { say } from '@/app/overlays';
import { usePanel, showStudio, closeStudio } from './panel';
import { step, studyBlock, missingMaps, type Steps, type Session } from './shaderDraft';
import { Icon, cx, tip } from '@/components/controls';
import { graphDocument } from '@/commands/nodes';
import { copy } from '@/model/math';
import { makeLayer } from '@/model/factory';
import type { Layer } from '@/model/types';
import { blankGraph, MAX_NODES, ownerOf, validateGraph, type GraphLayer } from '@/nodes/graph';
import { specFor } from '@/nodes/catalog';
import { bindTypes, directoryAt, nodeName } from '@/nodes/modules';
import { attach, byID, chain } from '@/nodes/network';
import { previewNetwork } from '@/nodes/runtime';
import { SignalProof } from '@/nodes/SignalProof';
import type { GraphNode, NodeGraph, Setting } from '@/nodes/types';
import { attachGraph } from '@/reel/routes';
import { scene, L } from '@/state/access';
import { editor, patchUI, readUI, useEditor } from '@/state/editor';
import { mutate } from '@/state/history';
import { openMaterialGraph, existing, shadePair } from './open';
import { Slider, Swatch, stopPreview } from './StudioFields';
import { channels, ids, type MapID } from './model';
import {
  feeding,
  updateDraft,
  disconnectMap,
  applyGrade,
  grades,
  type Grade,
  addPattern,
  addImage,
  patterns,
  useSwatch,
} from './looks';
import s from './FinishStudio.module.css';
import studio from './Studio.module.css';

/** Build a study from existing graph data, or stage a pair of new material nodes.
 * Opening, comparing, changing the map sources and cancelling leave no project edits. */
export function surfaceStudio(l?: Layer, source?: { owner: GraphLayer; node: GraphNode }) {
  const sc = scene(),
    layer = l && L(l.id);
  if (!source && (!layer?.space || !['Block', 'Card', 'Model'].includes(layer.space.role))) return;
  const output = source?.node ?? (layer && existing(sc, layer));
  let group = source?.owner ?? (layer && ownerOf(sc, layer.id));
  if (layer?.lock || group?.lock) return say('Unlock the layer and graph first', 'Lock');
  const path = output?.id.split('/') ?? [],
    nodeID = path.pop();
  if (path.length && group) group = directoryAt(group, editor().project.nodeTypes ?? [], path).group;
  const g = group ? copy(group.nodeGraph) : blankGraph();
  const root: GraphLayer = { ...(group ?? makeLayer('group', 'Material study', '', sc)), nodeGraph: g };
  let n = nodeID && byID(g, nodeID);
  if (!n && layer && !output) {
    if (g.nodes.length + 2 > MAX_NODES) return say('This graph is full', 'Info');
    n = shadePair(g, layer, sc, readUI().frame);
    // A new study is only attached by explicitly applying it. The direct
    // Open in Node Graph action instead starts cards and imported models on Original.
    g.nodes.at(-1)!.values.route = 'Apply to object';
  }
  if (!n) return;
  if (n.kind !== 'pbrSurface') {
    const upstream = chain(g, [n.id], true);
    n = g.nodes.find((t) => t.kind === 'pbrSurface' && upstream.includes(t.id));
    if (!n) return layer ? openMaterialGraph(layer) : say('Choose a Principled Surface', 'Info');
  }
  const session: Session = {
    owner: root,
    node: n.id,
    create: !group,
    target: layer?.id,
    title: layer?.name ?? root.name,
    scene: sc.id,
    role: layer?.space?.role,
    baseline: group && JSON.stringify(group.nodeGraph),
    missing: missingMaps(g, editor().project),
  };
  const address = layer ? 'layer:' + layer.id : 'node:' + root.id + ':' + (root.instancePath ?? '') + n.id;
  showStudio('3D', sc.id + ':' + address, <Finish session={session} />);
}
type Operation = (g: NodeGraph, mat: GraphNode) => void;
function Finish({ session }: { session: Session }) {
  const { owner, node: id, title } = session,
    initial = owner.nodeGraph;
  const [steps, push] = useState<Steps>(() => ({ current: initial, before: [], after: [] })),
    [dragging, preview] = useState<NodeGraph>(),
    g = dragging ?? steps.current,
    changed = steps.current !== initial;
  useLayoutEffect(() => {
    usePanel.setState({ dirty: changed });
  }, [changed]);
  const change = (next: NodeGraph | 'back' | 'forward') => {
    preview(undefined);
    push((s) => step(s, next));
    compare(false);
  };
  const [browse, library] = useState(false);
  const [page, choose] = useState<'Finish' | 'Coat' | 'Texture'>('Finish');
  const [channel, setChannel] = useState<MapID>('base'),
    [pair, bump] = useState(true),
    [view, setView] = useState<'Surface' | 'Map'>('Surface');
  const [original, compare] = useState(false),
    [wipe, split] = useState(false),
    [small, mobile] = useState<'Inputs' | 'Proof' | 'Edit'>('Edit');
  const staged = useDraftTextures(steps.current);
  const materials = useEditor((t) => t.project.materials),
    images = [...useEditor((t) => t.project.media).filter((m) => m.type === 'image'), ...staged.images];
  const folded = usePanel((t) => t.folded);
  const frame = useEditor((t) => (folded ? 0 : t.ui.frame)),
    active = useEditor((t) => t.ui.scene),
    project = useEditor((t) => t.project),
    sc = project.scenes[session.scene];
  const issue = useMemo(
    () => studyBlock(session, project, active, g, staged.staged),
    [session, project, active, g]
  );
  const stable = useMemo(() => new Set(initial.nodes.map((n) => n.id)), [initial]);
  const n = byID(g, id),
    current = g.links.find((w) => w.to === id && w.input === channel);
  const source = current && byID(g, current.from);
  const signalGraph = original ? initial : g;
  const result = useMemo(() => {
    if (!sc || active !== session.scene) return;
    try {
      return previewNetwork(sc, { ...owner, nodeGraph: signalGraph }, frame, id);
    } catch {
      return;
    }
  }, [sc, owner, frame, id, signalGraph, active, session.scene]);
  const render = byID(signalGraph, id),
    map = signalGraph.links.find((w) => w.to === id && w.input === channel);
  const viewed = (view === 'Map' && map && byID(signalGraph, map.from)) || render;
  const dividing = wipe && !original && viewed === render && !browse && !folded;
  const left = useMemo(() => {
    if (!dividing || !sc || active !== session.scene) return;
    try {
      return previewNetwork(sc, owner, frame, id).values.get(id)?.surface;
    } catch {
      return;
    }
  }, [dividing, sc, owner, frame, id, active, session.scene]);
  const index = Math.max(
    0,
    specFor(viewed).outputs.findIndex((p) => p.id === map?.output)
  );
  const out = g.nodes.find(
    (t) =>
      t.kind === 'surfaceOut' && g.links.some((w) => w.to === t.id && w.input === 'surface' && w.from === id)
  );
  const save = (open = false) => {
    const state = editor();
    const blocked = studyBlock(session, state.workingProject(), state.ui.scene, g, staged.staged);
    if (blocked || state.pending || dragging || staged.busy)
      return say(blocked || 'Finish the current edit first.', 'Info');
    const target = L(session.target),
      existing = session.create ? undefined : graphDocument(owner.id);
    if (session.create ? !target : !existing) return say('The target changed. Reopen the material.', 'Info');
    try {
      validateGraph(g);
    } catch {
      return say('Check the texture connections', 'Info');
    }
    mutate(
      () => {
        const host = existing ?? attachGraph(scene(), target!);
        if (session.create) host.name = target!.name + ' · Shading';
        // Assign in place: editing a definition uses a view of its body, not a document layer.
        Object.assign(host.nodeGraph, copy(g));
        staged.publish(state.workingProject());
      },
      out?.values.route === 'Original' ? 'Inactive material saved' : '3D material applied'
    );
    if (editor().revision === state.revision) return;
    staged.keep();
    closeStudio();
    if (open) {
      if (target) openMaterialGraph(target);
      else {
        const host = owner.id.split(':')[0];
        patchUI({
          graphLens: { owner: host, mode: 'Material' },
          nodeReveal: { owner: host, node: (owner.instancePath ?? '') + id },
        });
      }
    }
  };
  function work(fn: Operation, temporary = false) {
    try {
      const next = updateDraft(steps.current, stable, id, fn);
      if (owner.instancePath || next.nodes.some((t) => t.component)) {
        const [root, type] = owner.id.split(':');
        const source = graphDocument(root);
        const list = copy(editor().project.nodeTypes ?? []);
        const item = list.find((t) => t.id === type);
        if (item) item.body = next;
        bindTypes(list, [item && source ? copy(source.nodeGraph) : next]);
      }
      if (temporary) preview(next);
      else change(next);
      compare(false);
      return true;
    } catch (e) {
      say(e instanceof Error ? e.message : 'Check the connection', 'Info');
      return false;
    }
  }
  function value(t: GraphNode, k: string, v: Setting, temporary?: boolean) {
    work((graph) => {
      byID(graph, t.id).values[k] = v;
    }, temporary);
  }
  function disconnect(t: GraphNode, k: string) {
    work((graph) => disconnectMap(graph, t.id, k));
  }
  function linked(t: GraphNode, k: string, name: string, control: ReactNode) {
    const upstream = feeding(g, t.id, k);
    return upstream ? (
      <div key={k} className={s.link}>
        <span>{name}</span>
        <small>{nodeName(upstream)}</small>
        <button type="button" {...tip('Disconnect ' + name)} onClick={() => disconnect(t, k)}>
          <Icon name="Unplug" size={13} />
        </button>
      </div>
    ) : (
      control
    );
  }
  const slider = (t: GraphNode, k: string, label: string, max = 100, step = 1, min = 0, unit = '%') =>
    linked(
      t,
      k,
      label,
      <Slider
        key={k}
        name={label}
        value={Number(t.values[k])}
        on={(v, d) => value(t, k, v, d)}
        min={min}
        max={max}
        step={step}
        unit={unit}
      />
    );
  const color = (t: GraphNode, k: string, label: string) =>
    linked(
      t,
      k,
      label,
      <div key={k} className={s.color}>
        <span>{label}</span>
        <Swatch name={label} value={String(t.values[k])} on={(v, d) => value(t, k, v, d)} />
      </div>
    );
  function setting(t: GraphNode, k: string, label: string) {
    const port = specFor(t).controls.find((p) => p.id === k);
    return (
      <label className={s.choice}>
        {label}
        <select aria-label={label} value={t.values[k]} onChange={(e) => value(t, k, e.target.value)}>
          {port?.options?.map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
      </label>
    );
  }
  const sourceOptions = g.nodes.flatMap((t) =>
    specFor(t)
      .outputs.filter((p) => p.type === 'image')
      .map((p) => ({ id: t.id + ':' + p.id, text: nodeName(t) + ' · ' + p.title }))
  );
  const connectSource = (v: string) => {
    if (!v) return;
    work((graph, mat) => {
      const [tag, key] = v.split(':');
      if (tag === 'off') disconnectMap(graph, id, channel);
      else if (tag === 'make') addPattern(graph, mat, channel, key, channel === 'base' && pair);
      else if (tag === 'pic') addImage(graph, mat, channel, key);
      else if (tag === 'lib')
        useSwatch(
          graph,
          mat,
          materials!.find((t) => t.id === key)!,
          channel
        );
      else {
        attach(graph, { from: tag, output: key, to: id, input: channel });
      }
    });
  };
  const pattern = source && feeding(g, source.id, 'field');
  const uv =
    source &&
    (pattern
      ? feeding(g, pattern.id, pattern.kind === 'noiseField' ? 'x' : 'u')
      : feeding(g, source.id, 'u'));
  const titleFor = (k: MapID) => {
    const node = feeding(g, n.id, k);
    if (!node) return 'Empty';
    const gen = feeding(g, node.id, 'field');
    return gen?.kind === 'tileField'
      ? String(gen.values.pattern)
      : gen?.kind === 'noiseField'
        ? 'Noise'
        : nodeName(node);
  };
  const pickGrade = (t: Grade) => {
    work((_, n) => applyGrade(n, t));
    choose('Finish');
    mobile('Proof');
    setView('Surface');
    library(false);
  };
  function load(files: File[], slot?: MapID) {
    if (slot && files.length !== 1) return say('Choose a single map for this input.', 'Info');
    void staged.read(files, (items) => {
      let count = 0;
      const ok = work((graph, mat) => {
        const before = feeding(graph, mat.id, 'base');
        if (slot) {
          addImage(graph, mat, slot, items[0].id);
          const img = feeding(graph, mat.id, slot)!;
          img.label = items[0].name.slice(0, 55);
          if (slot === 'normal' && directXNormal(items[0].name)) img.values.channel = 'Normal flip Y';
          count = 1;
        } else {
          const nodes = textureSetup(graph, { x: mat.x, y: mat.y }, mat, items);
          count = nodes.filter((t) => t.kind === 'imageMap').length;
        }
        if (!before && feeding(graph, mat.id, 'base')) mat.values.color = '#ffffff';
      });
      if (ok) {
        setView('Surface');
        if (!slot) mobile('Inputs');
        say('Draft · ' + count + (count === 1 ? ' map connected' : ' maps connected'), 'Images');
      }
      return ok;
    });
  }
  function controls() {
    if (page === 'Finish')
      return (
        <>
          <h4>Shading</h4>
          {setting(n, 'shading', 'Shader')}
          {color(n, 'color', 'Base tint')}
          {slider(n, 'roughness', 'Roughness')}
          {slider(n, 'metallic', 'Metallic')}
          {slider(n, 'opacity', 'Opacity')}
          <h4>Light emission</h4>
          {color(n, 'radiance', 'Light color')}
          {slider(n, 'glow', 'Intensity', 500)}
          <h4>Relief</h4>
          {slider(n, 'normalScale', 'Normal scale', 300, 1, -300)}
          {slider(n, 'bump', 'Height', 300, 1, -300)}
          {slider(n, 'occlusion', 'Occlusion')}
        </>
      );
    if (page === 'Coat')
      return (
        <>
          <h4>Clearcoat</h4>
          {slider(n, 'coat', 'Clearcoat')}
          {slider(n, 'polish', 'Coat roughness')}
          <h4>Fabric</h4>
          {slider(n, 'sheen', 'Sheen')}
          <h4>Glass</h4>
          {slider(n, 'ior', 'IOR', 2.33, 0.01, 1, '')}
          {slider(n, 'transmit', 'Transmission')}
          {slider(n, 'thickness', 'Thickness', 10, 0.05, 0, '')}
          <p>
            For glass, lower roughness and use a lit environment behind the object. Clearcoat, sheen and
            transmission need Standard shading.
          </p>
        </>
      );
    return (
      <>
        <h4>{channels[channel]} map</h4>
        <select
          aria-label="Choose texture channel"
          value={channel}
          onChange={(e) => setChannel(e.target.value as MapID)}
        >
          {ids.map((k) => (
            <option key={k} value={k}>
              {channels[k]}
            </option>
          ))}
        </select>
        <select aria-label="Choose texture source" value="" onChange={(e) => connectSource(e.target.value)}>
          <option value="" disabled>
            {source ? 'Replace · ' + titleFor(channel) : 'Add a source…'}
          </option>
          {source && <option value="off:0">Disconnect map</option>}
          <optgroup label="Procedural">
            {patterns.map((s) => (
              <option key={s} value={'make:' + s}>
                {s}
              </option>
            ))}
          </optgroup>
          {!!materials?.length && (
            <optgroup label="Material Studio">
              {materials.map((m) => (
                <option key={m.id} value={'lib:' + m.id}>
                  {m.name}
                </option>
              ))}
            </optgroup>
          )}
          {!!images.length && (
            <optgroup label="Image assets">
              {images.map((m) => (
                <option key={m.id} value={'pic:' + m.id}>
                  {m.name}
                </option>
              ))}
            </optgroup>
          )}
          {!!sourceOptions.length && (
            <optgroup label="Graph sockets">
              {sourceOptions.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.text}
                </option>
              ))}
            </optgroup>
          )}
        </select>
        <TextureInput slot={channel} busy={staged.busy} load={(files) => load(files, channel)} />
        {channel === 'base' && (
          <label className={s.check}>
            <input type="checkbox" checked={pair} onChange={(e) => bump(e.target.checked)} />
            Generate matching normal &amp; clear tint
          </label>
        )}
        {!source && (
          <p>
            Select a pattern to create editable mapping, generator and conversion nodes. You can also use an
            image, a project swatch or another image socket.
          </p>
        )}
        {source && (
          <div className={s.link}>
            <Icon name="Link2" size={13} />
            <small>{nodeName(source)}</small>
            <button type="button" {...tip('Disconnect map')} onClick={() => disconnect(n, channel)}>
              <Icon name="Unplug" size={14} />
            </button>
          </div>
        )}
        {pattern?.kind === 'tileField' && (
          <>
            {setting(pattern, 'pattern', 'Pattern')}
            {slider(pattern, 'density', 'Density', 72, 1, 1, '')}
            {slider(pattern, 'seed', 'Seed', 250, 1, 0, '')}
          </>
        )}
        {pattern?.kind === 'noiseField' && (
          <>
            {slider(pattern, 'scale', 'Scale', 40, 0.1, 0, '')}
            {slider(pattern, 'detail', 'Octaves', 7, 1, 1, '')}
            {slider(pattern, 'rough', 'Roughness', 1, 0.01, 0, '')}
            {slider(pattern, 'w', 'W', 5, 0.01, -5, '')}
          </>
        )}
        {source?.kind === 'rampMap' && (
          <>
            <h4>Color ramp</h4>
            <div
              className={s.ramp}
              style={{
                background: `linear-gradient(90deg,${source.values.low},${source.values.mid} ${100 * Number(source.values.stop)}%,${source.values.high})`,
              }}
            />
            {color(source, 'low', 'Shadows')}
            {color(source, 'mid', 'Midtones')}
            {color(source, 'high', 'Lights')}
            {slider(source, 'stop', 'Midpoint', 1, 0.01, 0, '')}
            {setting(source, 'curve', 'Interpolation')}
          </>
        )}
        {source?.kind === 'normalMap' && (
          <>
            {slider(source, 'strength', 'Strength', 5, 0.01, -5, '')}
            {setting(source, 'format', 'Format')}
          </>
        )}
        {source?.kind === 'monoMap' && (
          <>
            {slider(source, 'gain', 'Gain', 4, 0.01, 0, '')}
            {slider(source, 'bias', 'Bias', 1, 0.01, -1, '')}
            {setting(source, 'mode', 'Mode')}
          </>
        )}
        {source?.kind === 'imageMap' && (
          <>
            {setting(source, 'filter', 'Filtering')}
            {setting(source, 'wrap', 'Sampling')}
            {setting(source, 'channel', 'Read')}
          </>
        )}
        {source?.kind === 'libraryMap' && setting(source, 'uvmode', 'Coordinates')}
        {uv?.kind === 'mappingField' && (
          <>
            <h4>UV mapping</h4>
            {slider(uv, 'sx', 'Scale U', 10, 0.01, -10, '')}
            {slider(uv, 'sy', 'Scale V', 10, 0.01, -10, '')}
            {slider(uv, 'angle', 'Rotation', 180, 1, -180, '°')}
            {slider(uv, 'tx', 'Offset U', 2, 0.01, -2, '')}
            {slider(uv, 'ty', 'Offset V', 2, 0.01, -2, '')}
            {setting(uv, 'wrap', 'Wrap')}
          </>
        )}
        {source &&
          'resolution' in source.values &&
          slider(source, 'resolution', 'Resolution', 1024, 16, 16, 'px')}
        {source && (
          <p>
            Controls shared with another channel also change that channel. Edit the full chain in Node Graph.
          </p>
        )}
      </>
    );
  }
  return (
    <div
      data-finish-studio=""
      tabIndex={-1}
      className={cx(studio.body, s.shell)}
      onKeyDown={(e) => {
        if (
          e.defaultPrevented ||
          e.nativeEvent.isComposing ||
          !(e.ctrlKey || e.metaKey) ||
          !['z', 'y'].includes(e.key.toLowerCase()) ||
          (e.target instanceof HTMLInputElement && ['text', 'number', 'search'].includes(e.target.type))
        )
          return;
        e.preventDefault();
        change(e.shiftKey || e.key.toLowerCase() === 'y' ? 'forward' : 'back');
      }}
    >
      <div className={s.top}>
        <button
          type="button"
          className={s.browse}
          {...tip('Browse finish library|Presets · Personal · Save finish')}
          aria-pressed={browse}
          onClick={() => library(!browse)}
        >
          <Icon name="SwatchBook" size={15} />
          <span>Library</span>
        </button>
        <Icon name="Box" size={16} />
        {session.target &&
        sc &&
        active === session.scene &&
        sc.layers.some((t) => t.id === session.target) ? (
          <select
            className={s.object}
            aria-label="3D material target"
            value={session.target}
            onChange={(e) => {
              const object = sc.layers.find((t) => t.id === e.target.value);
              if (object) surfaceStudio(object);
            }}
          >
            {sc.layers
              .filter((t) => t.space && ['Card', 'Block', 'Model'].includes(t.space.role))
              .map((t) => (
                <option key={t.id} value={t.id} disabled={t.lock}>
                  {t.name}
                  {t.lock ? ' · Locked' : ''}
                </option>
              ))}
          </select>
        ) : (
          <strong>{title}</strong>
        )}
        {out && (
          <select
            aria-label="Material routing"
            value={String(out.values.route)}
            onChange={(e) => value(out, 'route', e.target.value)}
          >
            <option>Apply to object</option>
            <option>Original</option>
          </select>
        )}
        <span className="flex" />
        <button
          type="button"
          {...tip('Undo draft edit|Ctrl Z')}
          disabled={!steps.before.length}
          onClick={() => change('back')}
        >
          <Icon name="Undo2" size={14} />
        </button>
        <button
          type="button"
          {...tip('Redo draft edit|Ctrl Shift Z')}
          disabled={!steps.after.length}
          onClick={() => change('forward')}
        >
          <Icon name="Redo2" size={14} />
        </button>
        <button
          type="button"
          aria-pressed={original}
          {...tip('Compare original surface')}
          onClick={() => {
            split(false);
            compare(!original);
          }}
        >
          <Icon name="Columns2" size={14} />
          <span>Before</span>
        </button>
        <button
          type="button"
          {...tip('Split surface comparison|Drag to compare the draft with its opening state')}
          aria-pressed={dividing}
          disabled={browse}
          onClick={() => {
            setView('Surface');
            mobile('Proof');
            compare(false);
            split(!dividing);
          }}
        >
          <Icon name="SquareSplitHorizontal" size={15} />
        </button>
        <button
          type="button"
          {...tip('Reset material study')}
          disabled={g === initial}
          onClick={() => {
            change(initial);
            split(false);
            compare(false);
          }}
        >
          <Icon name="RotateCcw" size={14} />
          <span>Reset</span>
        </button>
      </div>
      {issue && (
        <div role="status" className={s.conflict}>
          <Icon name="TriangleAlert" size={15} />
          {issue}
        </div>
      )}
      {browse && <FinishLibrary n={n} pick={pickGrade} back={() => library(false)} />}
      <div className={s.mobile}>
        {(['Inputs', 'Proof', 'Edit'] as const).map((t) => (
          <button type="button" key={t} aria-pressed={small === t} onClick={() => mobile(t)}>
            {t}
          </button>
        ))}
      </div>
      <div className={s.main} data-page={small}>
        <aside className={s.left}>
          <h4>
            Quick finishes{' '}
            <button
              className={s.more}
              type="button"
              onClick={() => library(true)}
              {...tip('Show all finishes')}
            >
              View all <Icon name="ArrowUpRight" size={13} />
            </button>
          </h4>
          <div className={s.catalog}>
            {grades.slice(0, 8).map((t) => (
              <button key={t.name} type="button" data-grade={t.name} onClick={() => pickGrade(t)}>
                <MiniSphere grade={t} />
                {t.name}
              </button>
            ))}
          </div>
          <h4>
            Map inputs <small>{ids.filter((k) => feeding(g, id, k)).length} / 8</small>
          </h4>
          <TextureInput busy={staged.busy} load={load} />
          {ids.map((k) => (
            <button
              type="button"
              key={k}
              data-finish-map={k}
              className={s.map}
              aria-pressed={page === 'Texture' && channel === k}
              onClick={() => {
                setChannel(k);
                choose('Texture');
                mobile('Edit');
                setView('Surface');
              }}
            >
              <i data-active={!!feeding(g, id, k)} />
              <span>{channels[k]}</span>
              <small title={titleFor(k)}>{titleFor(k)}</small>
              <Icon name="ChevronRight" size={12} />
            </button>
          ))}
          {!!materials?.length && (
            <>
              <h4>Link swatch</h4>
              <select
                aria-label="Link enabled project maps"
                value=""
                onChange={(e) => {
                  const t = materials.find((t) => t.id === e.target.value);
                  if (t) work((g, n) => useSwatch(g, n, t));
                }}
              >
                <option disabled value="">
                  All enabled channels…
                </option>
                {materials.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </>
          )}
        </aside>
        <div className={s.proof}>
          <div className={s.view}>
            <button
              type="button"
              aria-pressed={view === 'Surface' || !map}
              onClick={() => setView('Surface')}
            >
              Surface
            </button>
            <button
              type="button"
              disabled={!map}
              aria-pressed={!!map && view === 'Map'}
              onClick={() => setView('Map')}
            >
              {channels[channel]}
            </button>
            <span className="flex" />
            <small>{original ? 'Before' : `${g.nodes.length - initial.nodes.length} new nodes`}</small>
          </div>
          {result ? (
            <SignalProof
              asleep={folded || browse}
              baseline={left}
              group={owner}
              result={result}
              n={viewed}
              index={index}
              large
              studio
            />
          ) : (
            <p>Preview paused</p>
          )}
          <p>
            {out?.values.route === 'Original'
              ? 'Original is active. Choose Apply to object to use this material.'
              : left
                ? 'Drag to compare · Alt-drag to rotate · Shift-drag to relight'
                : viewed !== render
                  ? 'Evaluated map · Preview only'
                  : 'Drag to rotate · Shift-drag to relight · Double-click to reset'}
          </p>
        </div>
        <aside className={s.right}>
          <div className={s.view}>
            {(['Finish', 'Coat', 'Texture'] as const).map((k) => (
              <button
                type="button"
                aria-pressed={page === k}
                key={k}
                onClick={() => {
                  choose(k);
                  setView('Surface');
                }}
              >
                {k}
              </button>
            ))}
          </div>
          <div className={s.edit} key={page + channel}>
            <stopPreview.Provider value={() => preview(undefined)}>{controls()}</stopPreview.Provider>
          </div>
        </aside>
      </div>
      <div className={s.foot}>
        <small>
          <i />
          {owner.instancePath
            ? 'Shared definition · All linked instances'
            : staged.used.length
              ? `Draft · ${staged.used.length} new image${staged.used.length === 1 ? '' : 's'} on Apply`
              : 'Draft · Apply as one edit'}
        </small>
        <span className="flex" />
        <button
          className={s.open}
          type="button"
          data-open-material-graph=""
          {...tip('Open in Node Graph')}
          disabled={!!issue || staged.busy}
          onClick={() => save(true)}
        >
          <Icon name="Workflow" size={15} />
          <span>Open in Node Graph</span>
        </button>
        <button type="button" onClick={closeStudio}>
          Cancel
        </button>
        <button className={s.apply} type="button" disabled={!!issue || staged.busy} onClick={() => save()}>
          {out?.values.route === 'Original' ? 'Save inactive material' : 'Apply material'}
        </button>
      </div>
    </div>
  );
}
