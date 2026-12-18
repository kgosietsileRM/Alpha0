import { Launch } from '@/fx/Launch';
import { tags, tint } from '@/fx/Families';
import { useState, useLayoutEffect, useRef, lazy, Suspense, type PointerEvent } from 'react';
import { Icon, tip, styleVars } from '@/components/controls';
import { gesture } from '@/app/gesture';
import { say } from '@/app/overlays';
import { mutate } from '@/state/history';
import { selectScene, selectCurrent, useEditor, readUI, patchUI } from '@/state/editor';
import { L, scene, setValue } from '@/state/access';
import type { Layer, Scene } from '@/model/types';
import { ownerOf } from '@/nodes/graph';
import { setMode } from '@/timeline/viewport';
import { defaultsFor, fxKey, kinds, processors, type Kind } from '@/reel/specs';
import { isClip, pair, during } from '@/reel/timing';
import { branches, buildPath, drivenPort, inserts, routeOutput } from '@/reel/routes';
import { changeUnit, addProcessor, update, NodeRoutes, Parameters, Picker } from '@/reel/Rack';
import { Action, Blank, Hint, Line, Heading, List } from '@/reel/Common';
import { desk, useDesk, pickClip, showEdit } from '@/reel/desk';
import type { Domain, Unit } from '@/reel/types';
import { Pane, Q, useWork } from './Shell';
import { Search } from './Pool';
import { FxCurve } from './AutomationView';
import { proof } from './proof';
import { favorite, useLayout } from './prefs';
import s from '@/reel/Desk.module.css';
import a from './Effects.module.css';
const NodeEditor = lazy(() =>
  import('@/nodes/NodeEditor').then(({ NodeEditor }) => ({ default: NodeEditor }))
);
interface Target {
  layer: Layer;
  domain: Domain;
}
interface Props {
  target: Target;
  sc: Scene;
  current?: Unit;
}
function chooseKind(kind: Kind, t: Target) {
  addProcessor(t, kind);
  desk({ graph: false, node: '' });
}
function Catalog({ target: t }: { target: Target }) {
  const { show, frame } = useWork();
  const [text, set] = useState(''),
    [pinned, only] = useState(false);
  const pins = useLayout((st) => st.pins);
  const display = kinds.filter(
    (k) =>
      processors[k].type === t.domain &&
      (!pinned || pins.includes(k)) &&
      [processors[k].title, processors[k].about, tags[k]]
        .join(' ')
        .toLowerCase()
        .includes(text.trim().toLowerCase())
  );
  const add = (k: Kind) => {
    chooseKind(k, t);
    if (frame.mobile || !frame.get('rack')) show('rack');
  };
  return (
    <div className={a.catalog}>
      <div className={a.find}>
        <Search text={text} set={set} label="Search effects" />
        <Q icon="Star" label="Favorite effects only" active={pinned} onClick={() => only(!pinned)} />
      </div>
      <div className={a.lib}>
        {[...new Set(display.map((k) => tags[k]))].map((section) => (
          <div key={section} className={a.section} style={styleVars({ '--category': tint[section] })}>
            <div className={s.caption}>{section}</div>
            {display
              .filter((k) => tags[k] === section)
              .map((k) => {
                const spec = processors[k];
                return (
                  <div key={k} className={a.effect}>
                    <button
                      type="button"
                      draggable={!t.layer.lock}
                      onDragStart={(e) => {
                        e.stopPropagation();
                        e.dataTransfer.setData('kinetic/processor', k);
                        e.dataTransfer.effectAllowed = 'copy';
                      }}
                      data-add-fx={k}
                      disabled={t.layer.lock}
                      aria-label={'Add ' + spec.title}
                      data-tip={spec.about}
                      onClick={() => add(k)}
                    >
                      <i>
                        <Icon name={spec.icon} size={14} />
                      </i>
                      <b>{spec.title}</b>
                      <Icon name="Plus" size={13} />
                    </button>
                    <button
                      type="button"
                      {...tip((pins.includes(k) ? 'Unpin ' : 'Pin ') + spec.title)}
                      aria-pressed={pins.includes(k)}
                      onClick={() => favorite('pins', k)}
                    >
                      <Icon name="Star" size={13} />
                    </button>
                  </div>
                );
              })}
          </div>
        ))}
        {!display.length && (
          <div className={s.box}>
            <Hint>{pinned ? 'Use a star to pin effects here.' : 'No matches. Try another search.'}</Hint>
          </div>
        )}
      </div>
      <div className={a.presets}>
        <span>Presets</span>
        {(t.domain === 'image' ? ['Cinema', 'Retro'] : ['Dialogue', 'Radio', 'Dream']).map((p) => (
          <button
            type="button"
            key={p}
            {...tip('Apply ' + p + ' preset')}
            disabled={t.layer.lock}
            onClick={() => {
              addProcessor(t, undefined, p);
              desk({ graph: false });
              show('rack');
            }}
          >
            {p}
          </button>
        ))}
      </div>
    </div>
  );
}
function Source({ target: t, sc }: { target: Target; sc: Scene }) {
  const l = t.layer,
    pic = l.type === 'video',
    mate = pair(l, sc);
  const choose = (d: Domain) => {
    if (d === t.domain) return;
    if (mate && ((pic && d === 'audio') || (!pic && d === 'image'))) pickClip(mate.id);
    desk({ domain: d, unit: '', node: '', graph: false });
  };
  return (
    <div className={a.source}>
      <div className={a.switches}>
        <button
          type="button"
          aria-label="Picture effects"
          aria-pressed={t.domain === 'image'}
          disabled={!pic && !mate}
          onClick={() => choose('image')}
        >
          <Icon name="Film" size={14} />
          Picture
        </button>
        <button
          type="button"
          aria-label="Audio effects"
          aria-pressed={t.domain === 'audio'}
          disabled={!!(l.reel?.silent && !mate)}
          onClick={() => choose('audio')}
        >
          <Icon name="AudioLines" size={14} />
          Audio
        </button>
      </div>
      <List
        label="Effect target"
        value={l.id}
        compact
        onSet={(id) => {
          pickClip(id);
          desk({
            unit: '',
            node: '',
            graph: false,
            domain: sc.layers.find((k) => k.id === id)?.type === 'video' ? 'image' : 'audio',
          });
        }}
      >
        {sc.layers.filter(isClip).map((item) => (
          <option key={item.id} value={item.id}>
            {item.type === 'video' ? 'V' : 'A'} · {item.name} · {item.in}f
          </option>
        ))}
      </List>
    </div>
  );
}
/** Reorder only this signal domain; a combined A/V clip owns both lists. */
export function reorderInsert(rack: Unit[], domain: Domain, from: string, to: string) {
  const list = rack.filter((u) => processors[u.kind].type === domain),
    i = list.findIndex((u) => u.id === from),
    j = list.findIndex((u) => u.id === to);
  if (i < 0 || j < 0 || i === j) return;
  const [u] = list.splice(i, 1);
  list.splice(j, 0, u);
  let slot = 0;
  for (let k = 0; k < rack.length; k++) if (processors[rack[k].kind].type === domain) rack[k] = list[slot++];
}
function Stack({ target: t, current }: Props) {
  const list = inserts(t.layer, t.domain),
    locked = t.layer.lock;
  const [over, mark] = useState('');
  const { frame, show } = useWork();
  const select = (unit: string) => {
    desk({ unit });
    if (!frame.mobile && !frame.get('parameters') && frame.focus !== 'rack') show('parameters');
  };
  function drag(e: PointerEvent, node: Unit) {
    if (e.button || locked) return;
    e.preventDefault();
    const root = e.currentTarget.closest('[data-stack]')!;
    let last = '';
    gesture(
      e.nativeEvent,
      (_x, _y, ev) => {
        const target = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>('[data-unit]');
        last = target && root.contains(target) ? (target.dataset.unit ?? '') : '';
        mark(last);
      },
      (did) => {
        if (did && last && last !== node.id)
          update(t, (rack) => reorderInsert(rack, t.domain, node.id, last));
        mark('');
        select(node.id);
      },
      'grabbing',
      4,
      () => mark('')
    );
  }
  return (
    <div
      className={a.stack}
      data-stack=""
      data-drop={over === 'add' || undefined}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('kinetic/processor')) {
          e.preventDefault();
          e.stopPropagation();
          mark('add');
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) mark('');
      }}
      onDrop={(e) => {
        const k = e.dataTransfer.getData('kinetic/processor') as Kind;
        if (!kinds.includes(k)) return;
        e.preventDefault();
        e.stopPropagation();
        mark('');
        if (processors[k].type === t.domain) chooseKind(k, t);
      }}
    >
      <div className={a.stackbar}>
        <Icon name="Layers2" size={14} />
        <b>Effects stack</b>
        <small>{list.length} / 32</small>
        <div className="flex" />
        <button
          type="button"
          {...tip('Bypass all ' + (t.domain === 'image' ? 'picture' : 'audio') + ' inserts')}
          aria-pressed={!!list.length && list.every((u) => !!u.off)}
          disabled={locked || !list.length}
          onClick={() => {
            const enable = list.every((u) => u.off);
            update(
              t,
              (rack) => {
                for (const u of rack) if (processors[u.kind].type === t.domain) u.off = !enable;
              },
              false
            );
          }}
        >
          <Icon name="Power" size={13} />
          Bypass
        </button>
      </div>
      <div className={a.units}>
        {list.map((u, i) => {
          const spec = processors[u.kind];
          return (
            <div
              data-unit={u.id}
              data-unit-kind={u.kind}
              aria-current={current === u}
              data-over={over === u.id}
              data-off={!!u.off}
              key={u.id}
              style={styleVars({ '--category': tint[tags[u.kind]] })}
            >
              <button
                type="button"
                data-move-unit={u.id}
                onPointerDown={(e) => drag(e, u)}
                {...tip('Drag to reorder ' + spec.title)}
                disabled={locked}
              >
                <Icon name="GripVertical" size={14} />
              </button>
              <button
                type="button"
                {...tip('Bypass ' + spec.title)}
                disabled={locked}
                aria-pressed={!u.off}
                onClick={() => changeUnit(t, u, 'toggle')}
              >
                <Icon name="Power" size={14} />
              </button>
              <button
                type="button"
                className={a.title}
                {...tip('Inspect ' + spec.title)}
                onClick={() => select(u.id)}
              >
                <span>{String(i + 1).padStart(2, '0')}</span>
                <Icon name={spec.icon} size={14} />
                <b>{spec.title}</b>
              </button>
              <div className={a.moves}>
                <button
                  type="button"
                  disabled={locked || i === 0}
                  {...tip('Move ' + spec.title + ' up')}
                  onClick={() => changeUnit(t, u, 'up')}
                >
                  <Icon name="ChevronUp" size={12} />
                </button>
                <button
                  type="button"
                  disabled={locked || i === list.length - 1}
                  {...tip('Move ' + spec.title + ' down')}
                  onClick={() => changeUnit(t, u, 'down')}
                >
                  <Icon name="ChevronDown" size={12} />
                </button>
              </div>
              <button
                type="button"
                {...tip('Remove ' + spec.title)}
                disabled={locked}
                onClick={() => changeUnit(t, u, 'remove')}
              >
                <Icon name="X" size={13} />
              </button>
            </div>
          );
        })}
        {!list.length && <div className={a.target}>Drop an effect here or use the menu below.</div>}
      </div>
      <Picker target={t} />
    </div>
  );
}
function Inspector({ target: t, current: u }: Props) {
  if (!u)
    return (
      <Blank icon="SlidersHorizontal" title="No inserts">
        <Hint>Add an effect to start tuning {t.layer.name}.</Hint>
      </Blank>
    );
  const spec = processors[u.kind];
  return (
    <div key={u.id} className={a.inspector}>
      <section className={s.box}>
        <Heading
          icon={spec.icon}
          tail={
            <Q
              icon="RotateCcw"
              size={13}
              label="Reset effect controls"
              disabled={t.layer.lock}
              onClick={() =>
                update(
                  t,
                  (_, clip) => {
                    if (clip)
                      for (const [k, v] of Object.entries(defaultsFor(u.kind)))
                        if (!drivenPort(scene(), clip, u.id, k)) setValue(clip, fxKey(u, k), v);
                  },
                  false
                )
              }
            >
              Reset
            </Q>
          }
        >
          {spec.title}
        </Heading>
        <Hint>{spec.about}</Hint>
        <Launch scope="clip" owner={t.layer.id} unit={u.id} kind={u.kind} />
        <Parameters target={t} u={u} />
        {u.off && <span className={s.badge}>Bypassed</span>}
        <Line className={s.wrap}>
          {t.domain === 'image' && (
            <Q label="Inspect selected stage" icon="ScanEye" onClick={() => proof({ mode: 'Stage' })}>
              Stage
            </Q>
          )}
          <Q
            icon="ChartSpline"
            label="Open animation curves"
            onClick={() => {
              const key = fxKey(u, Object.keys(spec.params)[0]);
              patchUI({ prop: key, graph: { ...readUI().graph, channels: [key] } });
              setMode('graph');
            }}
          >
            Graph editor
          </Q>
        </Line>
      </section>
      {t.domain === 'image' && <Histogram />}
      <div className={s.box}>
        <Hint>Click a control to see its curve. Use ◆ to key a value. Double-click a label to reset it.</Hint>
      </div>
    </div>
  );
}
/** A small monitor read, not a second project render. It includes the selected
 * channel and comparison so it describes precisely what the artist sees. */
function Histogram() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const el = canvas.current!,
      source = document.getElementById('preview') as HTMLCanvasElement;
    const small = document.createElement('canvas');
    small.width = 160;
    small.height = 90;
    const cx = small.getContext('2d', { willReadFrequently: true })!,
      ctx = el.getContext('2d')!;
    let timer = 0;
    const refresh = () => {
      if (!el.clientWidth || !source.width) return;
      cx.clearRect(0, 0, 160, 90);
      cx.drawImage(source, 0, 0, 160, 90);
      const data = cx.getImageData(0, 0, 160, 90).data;
      ctx.clearRect(0, 0, el.width, el.height);
      ctx.globalCompositeOperation = 'screen';
      const bins = [new Uint16Array(256), new Uint16Array(256), new Uint16Array(256)];
      let peak = 1;
      for (let i = 0; i < data.length; i += 4)
        if (data[i + 3]) for (let k = 0; k < 3; k++) peak = Math.max(peak, ++bins[k][data[i + k]]);
      bins.forEach((bin, i) => {
        ctx.beginPath();
        ctx.moveTo(0, 158);
        for (let x = 0; x < 256; x++) ctx.lineTo(x * 2, 158 - (150 * Math.log1p(bin[x])) / Math.log1p(peak));
        ctx.lineTo(512, 158);
        ctx.strokeStyle = ['#ff8569', '#67e0a6', '#80a5ff'][i];
        ctx.fillStyle = ctx.strokeStyle + '58';
        ctx.fill();
        ctx.stroke();
      });
    };
    refresh();
    timer = window.setInterval(refresh, 240);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className={a.scope}>
      <div className={s.caption}>
        <Icon name="ChartNoAxesColumn" size={13} />
        RGB histogram
      </div>
      <canvas ref={canvas} width="512" height="160" aria-label="Viewer histogram" />
      <div>
        <span>0</span>
        <span>64</span>
        <span>128</span>
        <span>192</span>
        <span>255</span>
      </div>
    </div>
  );
}
function Lab(props: Props) {
  const { sc, target: t, current } = props,
    { layer: l, domain } = t;
  const { frame, show } = useWork(),
    mobile = frame.mobile;
  const [host, bind] = useState<HTMLDivElement | null>(null),
    [ports, set] = useState(false),
    { graph, node } = useDesk();
  const owner = ownerOf(sc, l.id),
    paths = branches(sc, l, domain),
    path = paths.find((b) => b.linked) ?? paths[0];
  const viewing = !!(graph && owner && path);
  const openInspector = () => {
    set(true);
    if (!mobile && !frame.get('parameters')) show('parameters');
  };
  function launch() {
    const target = L(l.id);
    if (!target) return;
    if (!path) {
      if (owner?.lock || l.lock) return say('Unlock the clip and graph first', 'Lock');
      let built = false;
      mutate(() => {
        built = !!buildPath(scene(), target, domain, true, true);
      });
      if (!built) return say('Not enough graph space', 'Info');
    }
    const branch =
      branches(scene(), target, domain).find((b) => b.linked) ?? branches(scene(), target, domain)[0];
    if (!branch) return;
    const first = branch.items.find((n) => n.clipFx?.unit === current?.id) ?? branch.head;
    patchUI({ nodeOwner: branch.owner.id });
    desk({ graph: true, node: first.id });
    set(!current);
  }
  const toggle = (
    <div className={a.switches}>
      <button
        type="button"
        {...tip('Effects stack')}
        data-rack-view="stack"
        aria-pressed={!viewing}
        onClick={() => {
          desk({ graph: false, node: '' });
          set(false);
        }}
      >
        <Icon name="Layers2" size={14} />
        Stack
      </button>
      <button
        type="button"
        {...tip(
          'Show nodes|' +
            (path ? 'Edit the connected graph' : 'Build an editable linked branch · Undo with Ctrl Z')
        )}
        data-rack-view="nodes"
        aria-pressed={viewing}
        onClick={launch}
      >
        <Icon name="Workflow" size={14} />
        Nodes
      </button>
    </div>
  );
  const inspector = (
    <div className={a.side}>
      {viewing && (
        <div className={a.switches}>
          <button type="button" aria-pressed={!ports} onClick={() => set(false)}>
            Clip controls
          </button>
          <button type="button" aria-pressed={ports} onClick={openInspector}>
            Node sockets
          </button>
        </div>
      )}
      <div hidden={!ports || !viewing} data-sockets="" className={a.sockets} ref={bind} />
      {(!ports || !viewing) && <Inspector {...props} />}
    </div>
  );
  const output = domain === 'audio' ? 'Audio Output' : 'Image Output';
  const routes = (
    <div className={a.routes}>
      <NodeRoutes l={l} domain={domain} open={launch} />
    </div>
  );
  const stack = <Stack {...props} />;
  const source = <Source target={t} sc={sc} />;
  const connect = () => {
    if (!path) return;
    const clip = L(l.id);
    if (clip) mutate(() => routeOutput(scene(), clip, domain, path.id, !path.live));
  };
  return (
    <>
      <Pane id="catalog">
        {!mobile && source}
        <Catalog target={t} />
      </Pane>
      {!mobile && (
        <Pane id="parameters" tag={l.name}>
          {inspector}
        </Pane>
      )}
      <Pane id="rack" tools={toggle}>
        {mobile && source}
        {viewing && owner ? (
          <>
            <div className={a.graph}>
              <Suspense fallback={<div className={s.box}>Opening graph…</div>}>
                <NodeEditor
                  key={owner.id + domain + l.id}
                  tabs={null}
                  barClass=""
                  embed={{
                    owner: owner.id,
                    initial: node,
                    inspector: host,
                    select: (n) => {
                      if (n) {
                        desk({ node: n.id, ...(n.clipFx?.layer === l.id ? { unit: n.clipFx.unit } : {}) });
                        set(!n.clipFx || n.clipFx.layer !== l.id);
                      } else {
                        desk({ node: '' });
                        set(true);
                      }
                    },
                    open: openInspector,
                    close: () => set(false),
                  }}
                />
              </Suspense>
              <div className={a.line}>
                <span data-live-path={!!path.live}>
                  <i />
                  {path.live ? 'Routed' : 'Preview only'}
                </span>
                <Action
                  small
                  label={(path.live ? 'Disconnect ' : 'Connect ') + output}
                  disabled={l.lock || owner.lock || !path.out}
                  onClick={connect}
                >
                  {path.live ? 'Disconnect' : 'Connect'} {output}
                </Action>
                <div className="flex" />
                <Q
                  icon="ArrowUpRight"
                  size={13}
                  label="Full node editor"
                  onClick={() => {
                    patchUI({ nodeOwner: owner.id });
                    setMode('nodes');
                  }}
                >
                  Full editor
                </Q>
              </div>
            </div>
            {mobile && inspector}
          </>
        ) : (
          <div className={a.deck}>
            {stack}
            {mobile && inspector}
            {current ? (
              <FxCurve sc={sc} l={l} u={current} />
            ) : (
              <div className={a.zero}>
                <Icon name="ChartSpline" size={24} />
                <b>Parameter keyframes</b>
                <Hint>Choose an effect to edit its curve here.</Hint>
              </div>
            )}
            {routes}
          </div>
        )}
      </Pane>
    </>
  );
}
export function Effects() {
  const sc = useEditor(selectScene),
    l = useEditor(selectCurrent),
    { domain, unit } = useDesk();
  const clips = sc.layers.filter(isClip);
  const f = readUI().frame;
  const fallback =
    clips.find((k) => during(k, f) && k.type === 'video') ?? clips.find((k) => during(k, f)) ?? clips[0];
  useLayoutEffect(() => {
    if (!isClip(l) && fallback) pickClip(fallback.id);
  }, [l?.id, fallback?.id]);
  if (!l || !isClip(l))
    return (
      <>
        <Pane id="catalog">
          <Blank icon="Film" title="No clips">
            <Action icon="Plus" label="Return to Cut" onClick={() => showEdit('Cut')}>
              Add a clip
            </Action>
          </Blank>
        </Pane>
        <Pane id="parameters">
          <Blank title="No target" icon="SlidersHorizontal">
            <Hint>Select a video or audio clip in Cut.</Hint>
          </Blank>
        </Pane>
        <Pane id="rack">
          <Blank icon="Layers" title="Choose a clip to process">
            <Action icon="Plus" label="Add media to sequence" onClick={() => showEdit('Cut')}>
              Open Cut
            </Action>
          </Blank>
        </Pane>
      </>
    );
  const d = l.type === 'audio' ? 'audio' : l.reel?.silent ? 'image' : domain;
  const list = inserts(l, d),
    current = list.find((u) => u.id === unit) ?? list[0];
  return <Lab key={l.id + d} sc={sc} current={current} target={{ layer: l, domain: d }} />;
}
