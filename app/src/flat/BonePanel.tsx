import { settings } from '@/puppet/session';
import { reparentJoint } from '@/puppet/author';
import { BoneTools, CustomChain } from '@/inspector/RigTools';
import { JointRules, MagnetPanel, RigTabs, Templates } from '@/puppet/Joints';
import { SkinPanel } from '@/puppet/Skin';
import { FacePanel, Parts } from '@/puppet/Character';
import { Motion } from '@/puppet/Motion';
import { run } from '@/commands/registry';
import { useState } from 'react';
import { Icon, Btn, LinkButton, cmd, cx, tip } from '@/components/controls';
import { Section, Property, Info } from '@/components/PropertyFields';
import { patchUI, selectCurrent, selectScene, useEditor, useView } from '@/state/editor';
import { editLayer } from '@/state/history';
import { LiveNumber } from '@/components/LiveFields';
import type { Layer } from '@/model/types';
import { canBind, channel, influence, selectedBone, validParent } from './rig';
import s from './Studio.module.css';

import { rigTools as tools } from './tools';
import type { BendSide } from './reach';
export function RigBar() {
  const l = useEditor(selectCurrent),
    ui = useView(({ rigTool, rigLayer, tool, puppet }) => ({ rigTool, rigLayer, tool, trail: puppet.trail }));
  if (!l?.skeleton || l.id !== ui.rigLayer) return null;
  const [icon, label, tipText] = tools[ui.rigTool];
  return (
    <div data-rig-bar="" className={s.rigbar}>
      <button className={s.rigLabel} {...cmd('panel', 'bone2')} {...tip(tipText)}>
        <Icon name={icon} size={16} />
        <span>{label}</span>
      </button>
      {ui.rigTool !== 'weights' && ui.rigTool !== 'add' && ui.rigTool !== 'bind' && ui.rigTool !== 'rest' && (
        <Btn
          act="rig-trails"
          icon="Route"
          label="Toggle motion trails|Adjust in Motion"
          active={ui.trail}
          disabled={!l.skeleton.bones.length}
        />
      )}
      <Btn act="rig-key" icon="DiamondPlus" label="Key pose" disabled={!l.skeleton.bones.length || l.lock} />
      <Btn act="rig-toggle" value={l.id} icon="Check" label="Exit rig" />
    </div>
  );
}
function PartBinding({ layer: l, bone }: { layer: Layer; bone: string }) {
  const sc = useEditor(selectScene),
    [part, set] = useState('');
  const choices = sc.layers.filter((t) => canBind(sc, l, t) && !(t.socket2 === bone && t.parent === l.id));
  const bound = sc.layers.filter((t) => t.socket2 === bone && t.parent === l.id);
  const target = choices.some((a) => a.id === part) ? part : choices[0]?.id || '';
  return (
    <>
      <div className={s.caption}>Rigid cutouts</div>
      {bound.map((p) => (
        <div key={p.id} className={s.entry}>
          <Icon name="Link" size={14} />
          <span>{p.name}</span>
          <Btn
            act="rig-unbind"
            value={p.id}
            icon="Unlink"
            label={'Detach ' + p.name}
            disabled={p.lock}
            size={14}
          />
        </div>
      ))}
      {choices.length ? (
        <div className={s.attach}>
          <select aria-label="Cutout layer" value={target} onChange={(e) => set(e.target.value)}>
            {choices.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          <LinkButton act="rig-bind" value={target} icon="Link">
            Attach
          </LinkButton>
        </div>
      ) : (
        !bound.length && <p className={s.note}>Add another flat layer to attach a cutout.</p>
      )}
    </>
  );
}
function BendSettings() {
  const side = useEditor((s) => s.ui.bendSide);
  return (
    <Info label="IK bend">
      <select
        aria-label="IK bend"
        value={side}
        onChange={(e) => patchUI({ bendSide: e.currentTarget.value as BendSide })}
      >
        {['Auto', 'Clockwise', 'Counterclockwise'].map((v) => (
          <option key={v}>{v}</option>
        ))}
      </select>
    </Info>
  );
}
function RigContent({ layer: l }: { layer: Layer }) {
  const { rigLayer, rigTool, bone2, page, tool, linked } = useView(
    ({ rigLayer, rigTool, bone2, puppet, tool }) => ({
      rigLayer,
      rigTool,
      bone2,
      page: puppet.page,
      linked: puppet.linked,
      tool,
    })
  );
  const rig = l.skeleton,
    bone = selectedBone(l, bone2);
  if (!rig)
    return (
      <>
        <p className={s.note}>
          Draw a joint chain to bend this artwork or attach other layers as rigid parts.
        </p>
        <button className={s.primary} {...cmd('rig-enable')}>
          <Icon name="Bone" />
          Enable bone rig
        </button>
        <LinkButton act="rig-enable" icon="GitBranch" value="chain">
          Start with a two-bone chain
        </LinkButton>
        <CustomChain />
        <Templates />
        <LinkButton act="rig-examples" icon="Play">
          Try rig examples
        </LinkButton>
      </>
    );
  if (l.id !== rigLayer)
    return (
      <>
        <p className={s.note}>
          {rig.bones.length} bones · The rig still animates while its guides are hidden.
        </p>
        <button className={s.primary} {...cmd('rig-toggle', l.id)}>
          <Icon name="Bone" />
          Show rig
        </button>
      </>
    );
  return (
    <>
      <div className={s.tools}>
        {Object.entries(tools)
          .filter(([k]) => k !== 'bind' || !l.space)
          .map(([k, [icon, label, guide]]) => (
            <Btn
              key={k}
              act="rig-tool"
              value={k}
              label={guide}
              active={tool === 'select' && rigTool === k}
              icon={icon}
              size={16}
              disabled={!bone && k !== 'add'}
            >
              <span>{label}</span>
            </Btn>
          ))}
      </div>
      {bone && <RigTabs l={l} />}
      {page === 'Joints' && <p className={s.note}>{tools[rigTool][2]}</p>}
      {rigTool === 'rest' && page === 'Joints' && (
        <>
          <label className={s.check}>
            <input
              aria-label="Link touching joints"
              type="checkbox"
              checked={linked}
              onChange={(e) => settings({ linked: e.currentTarget.checked })}
            />
            Link touching joints
          </label>
          <p className={s.note}>
            The guides show the rest skeleton. The circle is the start, the square is the end. Pose keys are
            not changed.
          </p>
        </>
      )}
      {!bone ? (
        <>
          <LinkButton act="rig-enable" icon="GitBranch" value="chain">
            Start with a two-bone chain
          </LinkButton>
          <Templates />
        </>
      ) : (
        <>
          <div className={s.attach}>
            <select
              aria-label="Active bone"
              value={bone.id}
              onChange={(e) => run('rig-pick', e.target.value)}
            >
              {rig.bones.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            <Btn act="rig-rename" label="Rename bone" icon="Pencil" size={14} />
          </div>
          {page === 'Magnets' && (
            <>
              <BendSettings />
              <MagnetPanel key={bone.id} l={l} b={bone} />
            </>
          )}
          {page === 'Skin' && <SkinPanel l={l} b={bone} />}
          {page === 'Parts' && (
            <>
              {!l.space && <PartBinding layer={l} bone={bone.id} />}
              <Parts l={l} b={bone} />
            </>
          )}
          {page === 'Face' && <FacePanel l={l} b={bone} />}
          {page === 'Motion' && <Motion l={l} b={bone} />}
          {page === 'Joints' && (
            <>
              <div className={s.branches}>
                {rig.bones.map((b) => (
                  <button
                    type="button"
                    key={b.id}
                    {...cmd('rig-pick', b.id)}
                    className={cx(bone === b && s.lit)}
                    data-bone-pick={b.id}
                    aria-pressed={b === bone}
                  >
                    <Icon name={b.parent ? 'CornerUpLeft' : 'Bone'} size={13} />
                    <span>{b.name}</span>
                  </button>
                ))}
              </div>
              <Info label="Parent">
                <select
                  aria-label="Parent bone"
                  value={bone.parent || ''}
                  onChange={(e) => {
                    const parent = e.target.value;
                    editLayer((o) => {
                      const b = selectedBone(o, bone.id);
                      if (b && validParent(o.skeleton!, b, parent)) reparentJoint(o, b, parent || undefined);
                    });
                  }}
                >
                  <option value="">Root</option>
                  {rig.bones
                    .filter((b) => validParent(rig, bone, b.id))
                    .map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                </select>
              </Info>
              <Property layer={l} channel={channel(bone)} label="Turn" unit="°" />
              <Property layer={l} channel={channel(bone, 'x')} label="Shift X" unit="px" />
              <Property layer={l} channel={channel(bone, 'y')} label="Shift Y" unit="px" />
              <div className={s.pair}>
                <LinkButton act="rig-key" icon="DiamondPlus">
                  Key pose
                </LinkButton>
                <LinkButton act="rig-reset" icon="RotateCcw">
                  Reset pose
                </LinkButton>
              </div>
              <BoneTools key={bone.id} layer={l} bone={bone} />
              <JointRules l={l} b={bone} />
              <label className={s.check}>
                <input
                  aria-label="Weighted deformation"
                  type="checkbox"
                  checked={rig.skin}
                  onChange={(e) => {
                    const enabled = e.target.checked;
                    editLayer((o) => {
                      o.skeleton!.skin = enabled;
                    });
                    if (!enabled && rigTool === 'weights') patchUI({ rigTool: 'pose' });
                  }}
                />
                Weighted deformation
              </label>
              {rig.skin && (
                <>
                  <Info label="Radius">
                    <LiveNumber
                      key={bone.id}
                      aria-label="Bone influence radius"
                      min={1}
                      max={20000}
                      value={bone.radius}
                      set={(v) =>
                        editLayer((o) => {
                          selectedBone(o, bone.id)!.radius = v;
                        })
                      }
                    />
                    px
                  </Info>
                  <Property layer={l} channel={influence} label="Strength" range={[0, 100]} unit="%" />
                </>
              )}
              {rigTool !== 'bind' && !l.space && <PartBinding layer={l} bone={bone.id} />}
              <LinkButton act="rig-tracks" icon="ChartGantt">
                Show rig tracks
              </LinkButton>
            </>
          )}
        </>
      )}
    </>
  );
}
export function BonePanel({ layer: l }: { layer: Layer }) {
  return (
    <Section
      id="bone2"
      title={l.skeleton ? 'Bone rig · ' + l.skeleton.bones.length : 'Bone rig'}
      actions={l.skeleton ? <Btn act="rig-more" icon="Ellipsis" label="Bone actions" /> : null}
    >
      <RigContent layer={l} />
    </Section>
  );
}
