import { lensFor, pictureTools } from '@/fx/catalog';
import { TimingTools } from '@/inspector/TimingTools';
import { ExpressionTools } from '@/inspector/ExpressionTools';
import { CompositeTools, MaskStack, MaskTools, EffectStack, EffectTools } from '@/inspector/FinishTools';
import { ParentTools, PinTools } from '@/inspector/RigTools';
import { TransformTools, DepthTools } from '@/inspector/Placement';
import { pair } from '@/reel/timing';
import { SoundTools, InlineRack } from '@/reel/Rack';
import { PhotoPanel, DrawingDetails } from '@/art/Details';
import { AssetPanel } from '@/flat/AssetPanel';
import { BonePanel } from '@/flat/BonePanel';
import { canRig } from '@/flat/context';
import { DrawPanel, StrokePanel, BrushSettings } from '@/flat/DrawPanel';
import { CurrentPanel, MobileInspectorTabs, usePanels } from './Rails';
import { SpatialInspector } from '@/space/SpatialInspector';
import { canCard } from '@/space/data';
import { ownerOf, members } from '@/nodes/graph';
import app from '@/app/App.module.css';
import { Scrollbar } from '@/app/Dividers';
import { dragInspector, fitInspector } from '@/app/inspector';
import { syncVertical } from '@/app/workspace';
import { run } from '@/commands/registry';
import { FX, blends } from '@/model/constants';
import { LiveColor, LiveNumber, useParameter } from './LiveFields';
import { pad } from '@/model/math';
import { drawn, isCel, putCel } from '@/model/tracks';
import type { DrawingLayer, Layer } from '@/model/types';
import { celAt } from '@/state/access';
import { readUI, selectScene, useEditor, editFrame } from '@/state/editor';
import { editLayer } from '@/state/history';
import { Fragment, useLayoutEffect, useRef, useState } from 'react';
import { Easing } from './Easing';
import { Options } from './Fields';
import s from './Inspector.module.css';
import { Choice, Info, Property, Section, Toggle } from './PropertyFields';
import { Btn, Chevron, Icon, LinkButton, Spacer, cmd, cx, tip } from './controls';

interface LayerProps {
  layer: Layer;
}
function Sound({ layer: l }: LayerProps) {
  const sc = useEditor(selectScene),
    voice = l.reel?.silent ? pair(l, sc) : l;
  const length = useEditor((state) => selectScene(state).n);
  return (
    <Section
      id="sound"
      title="Audio"
      actions={
        voice && (
          <Btn
            act="layer-flag"
            icon={voice.muted ? 'VolumeX' : 'Volume2'}
            label={voice.id !== l.id ? 'Mute linked sound' : 'Mute layer'}
            value={voice.id + ':muted'}
          />
        )
      }
    >
      {l.reel?.silent && <SoundTools layer={l} />}
      {!l.reel?.silent && (
        <>
          <Property layer={l} channel="level" range={[-60, 12]} unit="dB" />
          <Property layer={l} channel="pan" range={[-100, 100]} />
          {(['fadeIn', 'fadeOut'] as const).map((field, i) => (
            <label className={s.oneField} key={field}>
              <span>Fade {i ? 'out' : 'in'}</span>
              <LiveNumber
                min={0}
                max={length}
                data-layer={field}
                value={l[field] || 0}
                disabled={l.lock}
                set={(v) =>
                  editLayer((target) => {
                    target[field] = v;
                  })
                }
              />
            </label>
          ))}
          {l.type !== 'group' && (
            <div className={s.actionline}>
              <LinkButton act="lip-sync" icon="AudioLines">
                Lip sync
              </LinkButton>
              <LinkButton act="to-keys" icon="Activity">
                To keys
              </LinkButton>
            </div>
          )}
          <SoundTools layer={l} />
        </>
      )}
    </Section>
  );
}
function Transform({ layer: l }: LayerProps) {
  const camera = l.type === 'camera';
  if (l.type === 'adjust')
    return (
      <Section id="transform" title="Transform">
        <Property layer={l} channel="opacity" range={[0, 100]} unit="%" />
      </Section>
    );
  return (
    <Section
      id="transform"
      title="Transform"
      actions={
        <>
          <Btn act="reset-transform" icon="RotateCcw" label="Reset transform" className="dim" size={14} />
          <Btn act="transform-menu" icon="Ellipsis" label="Transform options" className="dim" />
        </>
      }
    >
      {l.separate ? (
        <>
          <Property layer={l} channel="x" unit="px" />
          <Property layer={l} channel="y" unit="px" />
        </>
      ) : (
        <Property layer={l} channel="x" paired />
      )}
      {camera ? (
        <Property layer={l} channel="zoom" range={[10, 300]} unit="%" />
      ) : (
        <Property layer={l} channel="sx" paired unit="%" />
      )}
      <Property layer={l} channel="rot" unit="°" />
      {camera ? (
        <Property layer={l} channel="shake" range={[0, 60]} unit="px" />
      ) : (
        <Property layer={l} channel="opacity" range={[0, 100]} unit="%" />
      )}
      {l.extra && (
        <>
          <Property layer={l} channel="ax" label="Anchor" paired />
          <Property layer={l} channel="skew" unit="°" />
          <Property layer={l} channel="z" unit="px" />
        </>
      )}
      {!camera && <TransformTools layer={l} />}
    </Section>
  );
}
function Drawing({ layer: l }: { layer: DrawingLayer }) {
  const drawing = useEditor((state) => celAt(l, editFrame(state))?.d || 0);
  return (
    <Section id="drawing" title="Drawing">
      <DrawingDetails layer={l} id={drawing} />
      {!l.drawings[drawing]?.chart && !l.drawings[drawing]?.strokes[0]?.art?.symbol && (
        <StrokePanel layer={l} />
      )}
      {!(l.inkPath && l.drawings[drawing]?.strokes[0]?.art) && <BrushSettings />}
      <Info label="Exposure">
        <select
          aria-label="Current drawing"
          data-cel-select=""
          value={drawing}
          disabled={l.lock}
          onChange={(e) => {
            const next = +e.currentTarget.value;
            editLayer((l) => putCel(l, readUI().frame, next));
          }}
        >
          <option value={0}>Blank</option>
          {Object.keys(l.drawings).map((n) => (
            <option value={n} key={n}>
              Drawing {pad(n)}
            </option>
          ))}
        </select>
      </Info>
      <div className={s.actionline}>
        <LinkButton act="cel" icon="Pencil" value="new">
          New
        </LinkButton>
        <LinkButton act="cel" icon="Copy" value="unique">
          Unique
        </LinkButton>
        <LinkButton act="cel-menu" icon="Ellipsis">
          More
        </LinkButton>
      </div>
    </Section>
  );
}
function TextProperties({ layer: l }: LayerProps) {
  const [input, setInput] = useState<string | null>(null);
  const edit = useParameter();
  return (
    <>
      <textarea
        rows={2}
        data-layer="text"
        aria-label="Text"
        disabled={l.lock}
        value={input ?? l.text ?? ''}
        data-live-field=""
        onChange={(e) => {
          const v = e.target.value;
          setInput(v);
          edit.preview(() =>
            editLayer((t) => {
              t.text = v;
            })
          );
        }}
        onBlur={() => {
          edit.finish();
          setInput(null);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            edit.cancel();
            setInput(null);
            e.currentTarget.blur();
          }
        }}
      />
      <Choice
        layer={l}
        label="Font"
        field="font"
        items={['Inter', 'Mono', 'serif', 'cursive', 'monospace']}
      />
      <Property layer={l} channel="size" label="Size" unit="px" />
      <Choice layer={l} label="Align" field="align" items={['center', 'left', 'right']} />
      <div className={s.actionline}>
        <Toggle layer={l} field="bold" label="Bold" />
        <Toggle layer={l} field="italic" label="Italic" />
      </div>
    </>
  );
}
function Appearance({ layer: l }: LayerProps) {
  if (l.photo) return <PhotoPanel layer={l} />;
  return (
    <Section id="content" title="Appearance">
      {l.type === 'text' && <TextProperties layer={l} />}
      {(l.type === 'shape' || l.type === 'guide') && (
        <>
          <Choice
            layer={l}
            field="shape"
            label="Shape"
            items={['Rectangle', 'Ellipse', 'Triangle', 'Star', ...(l.points ? ['Path'] : [])]}
          />
          <Property layer={l} channel="width" unit="px" />
          <Property layer={l} channel="height" unit="px" />
          <Property layer={l} channel="round" label="Radius" unit="px" />
        </>
      )}
      {l.type === 'shape' && (
        <>
          <div className={s.actionline}>
            <LinkButton act="morph" icon="PenTool" value="initial">
              Draw path
            </LinkButton>
            <LinkButton act="morph" icon="Spline" value="target">
              Draw target
            </LinkButton>
          </div>
          {l.morphTo && <Property layer={l} channel="morph" label="Morph" range={[0, 100]} unit="%" />}
        </>
      )}
      <Info label="Color">
        <LiveColor
          className="swatch"
          data-layer="fill"
          aria-label="Fill color"
          disabled={l.lock}
          value={l.fill || '#ff7346'}
          set={(color) => {
            editLayer((target) => {
              target.fill = color;
            });
          }}
        />{' '}
        {l.fill}
      </Info>
      <Property layer={l} channel="hue" unit="°" />
      {l.type !== 'solid' && (
        <>
          <Property layer={l} channel="stroke" unit="px" />
          <Info label="Stroke color">
            <LiveColor
              className="swatch"
              data-layer="strokeColor"
              aria-label="Stroke color"
              disabled={l.lock}
              value={l.strokeColor || '#14171e'}
              set={(color) => {
                editLayer((target) => {
                  target.strokeColor = color;
                });
              }}
            />
          </Info>
        </>
      )}
    </Section>
  );
}
function Compositing({ layer: l }: LayerProps) {
  const others = useEditor(selectScene).layers.filter((o) => o.id !== l.id && drawn(o));
  return (
    <Section id="composite" title="Compositing">
      <Choice layer={l} field="blend" label="Blend mode" items={Object.keys(blends)} />
      <Choice
        layer={l}
        field="matte"
        label="Track matte"
        items={[['', 'None'], ...others.map((o) => [o.id, o.name])]}
      />
      <Choice
        layer={l}
        field="matteMode"
        label="Matte type"
        items={['Alpha', 'Alpha Inverted', 'Luma', 'Luma Inverted']}
      />
      <Toggle layer={l} field="blur" label="Motion blur" />
      <Toggle layer={l} field="blending" label="Frame blending" />
      <Toggle layer={l} field="guide" label="Guide (preview only)" />
      <Toggle layer={l} field="draft" label="Draft sampling" />
      <CompositeTools layer={l} />
    </Section>
  );
}
function Effects({ layer: l }: LayerProps) {
  return (
    <Section
      id="fx"
      title={'Effects' + (l.fx.length ? ' · ' + l.fx.length : '')}
      actions={<Btn act="add-effect" icon="Plus" label="Add effect" />}
    >
      {l.type === 'video' && <InlineRack layer={l} domain="image" />}
      <EffectStack layer={l} />
      {l.fx.length ? (
        l.fx.map((effect, i) => {
          const fx = FX[effect.type];
          if (!fx) return null;
          const lens = lensFor(effect.type),
            spec = lens && pictureTools[lens];
          return (
            <div key={effect.id} className={s.module}>
              <div className={s.moduleTitle}>
                <Btn
                  act="effect-edit"
                  icon={effect.off ? 'EyeOff' : 'Eye'}
                  label="Bypass effect"
                  value={'toggle:' + effect.id}
                  active={!effect.off}
                  size={14}
                />
                <b>{fx[0]}</b>
                {i > 0 && (
                  <Btn act="effect-edit" icon="ChevronUp" label="Move up" value={'up:' + effect.id} />
                )}
                {i < l.fx.length - 1 && (
                  <Btn act="effect-edit" icon="ChevronDown" label="Move down" value={'down:' + effect.id} />
                )}
                <Btn act="effect-menu" icon="Ellipsis" label="Effect menu" value={effect.id} />
              </div>
              {!effect.off && (
                <>
                  <Property
                    layer={l}
                    channel={effect.id}
                    label={effect.vertical ? 'Vertical mix' : fx[1]}
                    range={[fx[2], fx[3]]}
                    unit={spec?.params[spec.primary][4]}
                  />
                  <EffectTools layer={l} item={effect} />
                </>
              )}
            </div>
          );
        })
      ) : (
        <LinkButton act="shelf" icon="Sparkles" value="fx">
          Browse effects
        </LinkButton>
      )}
    </Section>
  );
}
const fields = {
  x: 'X offset',
  y: 'Y offset',
  w: 'Width',
  h: 'Height',
  rot: 'Rotation',
  op: 'Opacity',
  soft: 'Feather',
  ex: 'Expansion',
};
function Masks({ layer: l }: LayerProps) {
  return (
    <Section
      id="masks"
      title={'Masks' + (l.masks.length ? ' · ' + l.masks.length : '')}
      actions={<Btn act="add-mask" icon="Plus" label="Add mask" />}
    >
      <MaskStack layer={l} />
      {l.masks.length ? (
        l.masks.map((mask, i) => (
          <div key={mask.id} className={s.module}>
            <div className={s.moduleTitle}>
              <Btn
                act="mask-edit"
                icon={mask.off ? 'EyeOff' : 'Eye'}
                label="Toggle mask"
                value={mask.id + ':toggle'}
                size={14}
              />
              <b>{mask.kind}</b>
              <Btn act="mask-edit" icon="Trash2" label="Delete mask" value={mask.id + ':delete'} size={14} />
            </div>
            <select
              data-mask={mask.id}
              aria-label="Mask operation"
              value={mask.mode}
              disabled={l.lock}
              onChange={(e) => {
                const mode = e.currentTarget.value;
                editLayer((target) => {
                  const item = target.masks.find((x) => x.id === mask.id);
                  if (item) item.mode = mode;
                });
              }}
            >
              <Options list={['Add', 'Subtract', 'Intersect', 'Difference']} />
            </select>
            <MaskTools layer={l} item={mask} index={i} />
            {Object.entries(fields).map(([k, label]) => (
              <Property
                key={k}
                layer={l}
                channel={mask.id + k}
                label={label}
                unit={k === 'rot' ? '°' : k === 'op' ? '%' : 'px'}
              />
            ))}
            {mask.morphTo && (
              <Property layer={l} channel={mask.id + 'morph'} label="Morph" range={[0, 100]} unit="%" />
            )}
            <div className={s.actionline}>
              <LinkButton act="mask-edit" icon="Repeat2" value={mask.id + ':invert'}>
                {mask.inverse ? 'Normal' : 'Invert'}
              </LinkButton>
              <LinkButton act="morph" icon="Spline" value={mask.id}>
                Draw target
              </LinkButton>
            </div>
          </div>
        ))
      ) : (
        <LinkButton act="add-mask" icon="Plus">
          Add mask
        </LinkButton>
      )}
    </Section>
  );
}
function Rig({ layer: l }: LayerProps) {
  const others = useEditor(selectScene)
    .layers.filter((other) => other.id !== l.id)
    .map((o) => [o.id, o.name]);
  return (
    <Section id="rig" title="Parent & rig">
      {l.socket2 && (
        <LinkButton act="rig-unbind" value={l.id} icon="Unlink">
          Detach from bone
        </LinkButton>
      )}
      <Choice layer={l} field="parent" label="Parent" items={[['', 'None'], ...others]} />
      <Choice
        layer={l}
        field="inherit"
        label="Inherit"
        items={['All', 'Position', 'Position + rotation', 'Position + scale']}
      />
      <Choice
        layer={l}
        field="constraint"
        label="Constraint"
        items={[['', 'None'], 'Look at', 'Position', 'Rotation', 'Scale', 'IK']}
      />
      <Choice layer={l} field="target" label="Target" items={[['', 'None'], ...others]} />
      <ParentTools layer={l} />
      {l.type === 'bone' && (
        <>
          <Property layer={l} channel="tip" label="Length" unit="px" />
          <LinkButton act="ik" icon="Bone">
            Set up two-bone IK
          </LinkButton>
        </>
      )}
      <div className={s.actionline}>
        <LinkButton act="tool" icon="Route" value="path">
          Draw path
        </LinkButton>
        <LinkButton act="pose" icon="PersonStanding">
          Poses
        </LinkButton>
      </div>
      {l.path && (
        <>
          <Property layer={l} channel="path" label="Progress" unit="%" />
          <Toggle layer={l} field="orient" label="Orient to path" />
        </>
      )}
      <Property layer={l} channel="bend" unit="px" />
      {l.pins.map((p, i) => (
        <Fragment key={p.id}>
          <div className={s.moduleTitle}>
            <b>Pin {i + 1}</b>
            <Btn act="remove-pin" icon="Trash2" label="Remove pin" value={p.id} size={14} />
          </div>
          <Property layer={l} channel={p.id + 'x'} label="X offset" />
          <Property layer={l} channel={p.id + 'y'} label="Y offset" />
          <PinTools layer={l} pin={p} index={i} />
        </Fragment>
      ))}
      <LinkButton act="add-pin" icon="Pin">
        Deformation pin
      </LinkButton>
    </Section>
  );
}
function Timing({ layer: l }: LayerProps) {
  return (
    <Section id="timing" title="Timing">
      <div className={s.actionline}>
        <LinkButton act="timing" icon="Timer">
          Edit timing
        </LinkButton>
        <LinkButton act="trim-menu" icon="Scissors">
          Trim
        </LinkButton>
      </div>
      <TimingTools layer={l} />
      <Choice layer={l} label="Repeat" field="cycle" items={['None', 'Loop', 'Ping-pong']} />
      <Toggle layer={l} field="reverse" label="Reverse playback" />
      {l.type === 'video' && (
        <>
          <Choice
            layer={l}
            label="Render frames"
            field="sample"
            items={['Nearest', 'Blend', 'Motion estimate']}
          />
          <LinkButton act="footage-settings" icon="Film" value={l.src}>
            Source FPS & proxy
          </LinkButton>
        </>
      )}
      {l.remap && <Property layer={l} channel="source" label="Remap" unit=" f" />}
      <LinkButton act="time-remap" icon="TimerReset">
        {l.remap ? 'Disable' : 'Enable'} time remapping
      </LinkButton>
    </Section>
  );
}
function NodeBanner({ layer: l }: LayerProps) {
  const sc = useEditor(selectScene),
    owner = ownerOf(sc, l.id);
  if (!owner) return null;
  const group = owner === l;
  const count = members(sc, owner.id).length;
  return (
    <div className={s.nodeBanner}>
      <button {...cmd('open-nodes', owner.id)} {...tip('Open Node Graph|6')}>
        <Icon name="Workflow" size={17} />
        <span>{group ? 'Open Node Graph' : owner.name}</span>
        {group && (
          <small>
            {count} layer{count === 1 ? '' : 's'}
          </small>
        )}
      </button>
      {group ? (
        <Btn act="node-members" label="Add layers to graph" icon="Plus" value={owner.id} size={15} />
      ) : null}
      <Btn
        act="node-bypass"
        value={owner.id}
        icon="Power"
        active={!owner.nodeGraph.disabled}
        label={owner.nodeGraph.disabled ? 'Enable node graph' : 'Bypass node graph'}
        size={14}
      />
    </div>
  );
}
function LayerSettings({ layer: l }: LayerProps) {
  return (
    <>
      {l.lock && (
        <button {...cmd('layer-flag', l.id + ':lock')} className={s.lockBanner}>
          <Icon name="Lock" size={13} /> Locked · Click to unlock
        </button>
      )}
      {(l.nodeGraph || l.folder) && <NodeBanner layer={l} />}
      {(l.type === 'audio' || l.type === 'video' || l.nodeGraph) && <Sound layer={l} />}
      {l.space ? <SpatialInspector layer={l} /> : l.type !== 'audio' && <Transform layer={l} />}
      {!l.space && (canCard(l) || ['camera', 'null', 'bone'].includes(l.type)) && (
        <Section id="spatial" title={canCard(l) ? '2.5D artwork' : 'Convert to 3D'}>
          {canCard(l) ? (
            <>
              <p className={s.hint}>
                Place this layer in depth. Adjust parallax, perspective and shading without changing the
                source artwork.
              </p>
              <LinkButton act="space-card" icon="SquareStack">
                Enable 2.5D
              </LinkButton>
              <DepthTools layer={l} flat />
            </>
          ) : (
            <LinkButton act="space-upgrade" icon="Box">
              Convert to 3D
            </LinkButton>
          )}
        </Section>
      )}
      <Easing layer={l} />
      {!l.space && l.type === 'camera' && (
        <Section id="camera" title="Camera">
          <Property layer={l} channel="dof" range={[0, 60]} unit="px" />
          <Property layer={l} channel="focus" unit="px" />
          <LinkButton act="camera-cut" icon="Video">
            Cut to this camera
          </LinkButton>
        </Section>
      )}
      {l.drawGroup && <DrawPanel layer={l} />}
      {isCel(l) && <Drawing layer={l} />}
      {['shape', 'text', 'solid', 'guide'].includes(l.type) && <Appearance layer={l} />}
      {drawn(l) && <Compositing layer={l} />}
      {l.type === 'group' && (
        <Section id="composite" title="Group compositing">
          <Choice layer={l} field="blend" label="Blend mode" items={Object.keys(blends)} />
        </Section>
      )}
      {(drawn(l) || l.type === 'group') && <Effects layer={l} />}
      {drawn(l) && <Masks layer={l} />}
      {canRig(l) && <BonePanel layer={l} />}
      {!l.space && l.type !== 'audio' && <Rig layer={l} />}
      <Timing layer={l} />
      {l.type === 'comp' && <AssetPanel layer={l} />}
      {l.type === 'comp' && (
        <Section id="instance" title="Composition">
          <Toggle layer={l} field="collapse" label="Full child resolution" />
          <div className={s.actionline}>
            <LinkButton act="open-comp" icon="Clapperboard">
              Open
            </LinkButton>
            <LinkButton act="unique-comp" icon="Copy">
              Unique
            </LinkButton>
          </div>
          <LinkButton act="override" icon="SlidersHorizontal">
            Expose a property
          </LinkButton>
          {l.overrides?.map((o) => (
            <Property layer={l} key={o.key} channel={o.key} />
          ))}
        </Section>
      )}
      <Section id="expressions" title="Expressions">
        <div className={s.actionline}>
          <LinkButton act="expression" icon="Braces">
            Editor
          </LinkButton>
          <LinkButton act="link-property" icon="Link">
            Link
          </LinkButton>
        </div>
        <ExpressionTools layer={l} />
        {Object.entries(l.props)
          .filter(([, p]) => p.custom)
          .map(([key, track], i) => {
            const type = track.custom;
            return (
              <Property
                key={key}
                layer={l}
                channel={key}
                label={`${i + 1}. ${track.label}`}
                checkbox={type === 'Checkbox'}
                range={type === 'Slider' ? [0, 100] : type === 'Color (RGB)' ? [0, 255] : undefined}
                unit={type === 'Angle' ? '°' : undefined}
              />
            );
          })}
        <LinkButton act="add-control" icon="Plus">
          Add control
        </LinkButton>
      </Section>
    </>
  );
}
export function Inspector() {
  const { layer, section } = usePanels();
  const rig = useEditor((s) => s.ui.rigLayer);
  const controls = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = controls.current!;
    const observer = new ResizeObserver(() => {
      fitInspector();
      syncVertical();
    });
    observer.observe(box);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    controls.current!.scrollTop = 0;
  }, [layer?.id, section]);
  useLayoutEffect(() => {
    fitInspector();
    syncVertical();
  }, [layer, section]);
  return (
    <aside id="inspector" className={cx(s.inspector, app.dock)} aria-label="Inspector">
      <div className={cx(s.inspectorHead, app.dockHead)} id="inspector-head">
        {!layer && <div className={app.dockName}>Inspector</div>}
        {layer && (
          <button className="layer-pick" {...cmd('layer-pick')} {...tip('Inspect a layer')}>
            <i style={{ background: layer.color }} />
            <span>{layer.name}</span>
            <Chevron />
          </button>
        )}
        {layer?.skeleton && rig === layer.id && (
          <span className={s.crumb}>
            <Icon name="ChevronRight" size={14} />
            rig
          </span>
        )}
        <Spacer />
        <Btn act="dock-close" value="inspector" icon="PanelRightClose" label="Close inspector" />
      </div>
      <MobileInspectorTabs />
      <div
        id="controls"
        ref={controls}
        className={cx(s.controls, 'scroll', layer?.lock && 'locked')}
        data-id={layer?.id}
        onPointerDown={(e) => dragInspector(e.nativeEvent)}
        onDoubleClick={(e) => {
          const target = e.target as Element;
          const el = target.closest<HTMLElement>('[data-dragvalue]');
          if (el && !(target instanceof HTMLInputElement)) run('prop-menu', el.dataset.dragvalue, el);
        }}
      >
        {layer ? (
          <CurrentPanel.Provider value={section}>
            <LayerSettings layer={layer} key={layer.id} />
          </CurrentPanel.Provider>
        ) : (
          <div className="empty">
            <Icon name="SlidersHorizontal" size={26} />
            <span>Add a layer to start editing</span>
            <LinkButton act="add-menu" icon="Plus">
              Add layer
            </LinkButton>
          </div>
        )}
      </div>
      <Scrollbar panel="ui" />
    </aside>
  );
}
