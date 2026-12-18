import { driven } from '@/nodes/runtime';
import { offsetKey } from '@/puppet/types';
import { removeJointData, setupPreset, forgetControls, type Preset } from '@/puppet/author';
import { settings } from '@/puppet/session';
import { keyPose } from '@/puppet/edit';
import { pop, say } from '@/app/overlays';
import { closeDrawer, refresh, setWorkspace } from '@/app/workspace';
import { at } from '@/commands/menus';
import { register, run } from '@/commands/registry';
import { confirmDialog, inputDialog } from '@/components/Fields';
import { attachJoint, selectionBounds, paintOverlay, paintPreview } from '@/engine/compositor';
import { pause } from '@/engine/transport';
import type { Layer, Bone2 } from '@/model/types';
import { L, cur, scene, setValue } from '@/state/access';
import { patchUI, selectLayer, publishDraft, readUI, resetSelection } from '@/state/editor';
import type { EditorUI } from '@/state/view';
import { assertEditable, mutate } from '@/state/history';
import { measureTimeline, scrollToLayer } from '@/timeline/viewport';
import { canRig } from './context';
import {
  boneTrack,
  canBind,
  channel,
  createRig,
  fitChain,
  influence,
  jointTracks,
  labelBone,
  selectedBone,
  starterChain,
} from './rig';

export function pickBone(b?: Bone2) {
  const k = b ? channel(b) : influence;
  resetSelection();
  patchUI({ bone2: b?.id, prop: k, graph: { ...readUI().graph, channels: [k] } });
  paintOverlay();
}
function editRig(l: Layer, tool: EditorUI['rigTool']) {
  if (!l.skeleton) return;
  pause();
  if (cur() !== l) selectLayer(l.id);
  if (readUI().uiMode === 'time') setWorkspace('studio');
  if (!l.open || l.dopeClosed) {
    l.open = true;
    l.dopeClosed = false;
    publishDraft();
  }
  const b = selectedBone(l, readUI().bone2);
  patchUI({
    section: 'bone2',
    rightOpen: true,
    tool: 'select',
    spaceOpen: false,
    rigLayer: l.id,
    rigTool: tool,
    clipTool: 'select',
  });
  pickBone(b);
  settings({
    page: tool === 'reach' ? 'Magnets' : tool === 'weights' ? 'Skin' : tool === 'bind' ? 'Parts' : 'Joints',
    pivot: undefined,
  });
  closeDrawer();
  refresh();
  scrollToLayer(l.id);
}
export function leaveRig() {
  const l = cur();
  const prop = Object.keys(l?.props || {}).find((k) => !boneTrack(k) && l?.props[k].keys.length) || 'x';
  resetSelection();
  patchUI({
    rigLayer: undefined,
    bone2: undefined,
    tool: 'select',
    section: 'transform',
    prop,
    graph: { ...readUI().graph, channels: [prop] },
  });
  measureTimeline();
  paintPreview(true);
}
export function bindPart(rig: Layer, part?: Layer) {
  const b = selectedBone(rig, readUI().bone2);
  if (!b || !assertEditable(rig)) return;
  if (!canBind(scene(), rig, part)) return say('Choose an unlocked 2D part outside the parent chain', 'Info');
  mutate(() => {
    if (!attachJoint(part, rig, b.id)) return say('Cannot bind at zero scale', 'Info');
    say(`${part.name} attached to ${b.name}`, 'Link');
  });
}
function remove(l: Layer, bone?: Bone2) {
  const rig = l.skeleton!;
  const bound = scene().layers.filter(
    (a) => a.parent === l.id && a.socket2 && (!bone || bone.id === a.socket2)
  );
  if (bound.some((a) => a.lock)) return say('Unlock attached parts before removing bones', 'Lock');
  confirmDialog(
    bone ? 'Remove ' + bone.name + '?' : 'Remove bone rig?',
    'The selected bones, their weights and their keyframes will be removed. Bound parts will detach at this pose.',
    'Remove',
    () =>
      mutate(() => {
        for (const part of bound) attachJoint(part);
        const remove = bone ? [bone] : rig.bones;
        const keys = new Set(remove.flatMap(jointTracks));
        if (!bone) keys.add(influence);
        for (const key of keys) delete l.props[key];
        if (l.show) l.show = l.show.filter((k) => !keys.has(k));
        if (l.favs) l.favs = l.favs.filter((k) => !keys.has(k));
        if (bone) {
          removeJointData(l, bone);
          rig.bones = rig.bones.filter((b) => b !== bone);
          rig.weights = rig.weights?.filter((m) => m.bone !== bone.id);
          pickBone(rig.bones[0]);
          if (!rig.bones.length) patchUI({ rigTool: 'add' });
        } else {
          forgetControls(l, Object.keys(l.props).filter(boneTrack));
          delete l.skeleton;
          leaveRig();
        }
      })
  );
}
register({
  'rig-toggle': (v) => {
    const l = v ? L(v) : cur();
    if (!canRig(l)) return say('Select 2D artwork or a group first', 'Bone');
    if (!l.skeleton) {
      if (l !== cur()) selectLayer(l.id);
      return run('rig-enable');
    }
    if (readUI().rigLayer === l.id) return leaveRig();
    editRig(l, l.skeleton.bones.length ? 'pose' : 'add');
  },
  'rig-fit': (v) => {
    const l = cur();
    if (!canRig(l) || !assertEditable(l) || l.skeleton?.bones.length) return;
    const [count, axis, span] = v.split(':');
    if (
      !Number.isFinite(+count) ||
      !Number.isFinite(+span) ||
      !['Right', 'Down', 'Up', 'Left'].includes(axis)
    )
      return;
    mutate(() => {
      if (!l.skeleton) createRig(l);
      fitChain(l, selectionBounds(l), +count, axis, +span);
    });
    editRig(l, 'pose');
  },
  'rig-enable': (v) => {
    const l = cur();
    if (!canRig(l) || !assertEditable(l)) return;
    const preset = ['Humanoid', 'Chain', 'Mechanism'].includes(v);
    if (l.skeleton && v !== 'chain' && !preset) return editRig(l, l.skeleton.bones.length ? 'pose' : 'add');
    if (l.skeleton?.bones.length) return;
    mutate(() => {
      if (!l.skeleton) createRig(l);
      if (v === 'chain') starterChain(l, selectionBounds(l));
      if (preset) setupPreset(l, v as Preset, selectionBounds(l));
    });
    editRig(l, v === 'chain' || preset ? 'pose' : 'add');
  },
  'rig-tool': (v) => {
    const l = cur();
    if (!l?.skeleton) return;
    if (!l.skeleton.bones.length && v !== 'add') return say('Draw a bone or start with a chain', 'Bone');
    if (v === 'reach') {
      const picked = selectedBone(l, readUI().bone2);
      const tip = picked?.parent
        ? picked
        : l.skeleton.bones.find((b) => b.parent === picked?.id) || l.skeleton.bones.find((b) => b.parent);
      if (!tip) return say('Draw a second bone from the first bone’s tip for IK', 'Bone');
      patchUI({ bone2: tip.id });
    }
    if (v === 'bind' && l.space) return say('Use flat 2D layers for cutouts', 'Info');
    if (v === 'weights' && !l.skeleton.skin) {
      if (!assertEditable(l)) return;
      mutate(() => {
        l.skeleton!.skin = true;
      });
    }
    editRig(l, v as EditorUI['rigTool']);
  },
  'rig-trails': () => {
    settings({ trail: !readUI().puppet.trail });
    paintOverlay();
  },
  'rig-pick': (v) => {
    const l = cur();
    if (l) pickBone(selectedBone(l, v));
  },
  'rig-bind': (v) => {
    const rig = cur();
    if (rig?.skeleton) bindPart(rig, L(v));
  },
  'rig-unbind': (v) => {
    const part = L(v);
    if (!part?.socket2 || !assertEditable(part) || !assertEditable(L(part.parent))) return;
    mutate(() => attachJoint(part), 'Part detached');
  },
  'rig-key': (mode) => {
    const l = cur();
    if (!l?.skeleton?.bones.length || !assertEditable(l)) return;
    mutate(() => {
      keyPose(l, mode || 'full');
      resetSelection();
      l.open = true;
      l.dopeClosed = false;
    }, 'Pose keyed');
  },
  'rig-reset': (v) => {
    const l = cur();
    if (!l?.skeleton || !assertEditable(l)) return;
    mutate(() => {
      for (const b of l.skeleton!.bones)
        if (!v || v === b.id) {
          for (const k of jointTracks(b)) if (!driven(l, k, readUI().frame, scene())) setValue(l, k, 0);
          if (l.props[offsetKey(b)]) setValue(l, offsetKey(b), 0);
        }
    }, 'Rest pose');
  },
  'rig-more': (_, el) => {
    const l = cur();
    if (!l?.skeleton) return;
    const b = selectedBone(l, readUI().bone2);
    pop(at(el), [
      b?.name,
      b && ['Rename bone…', 'rig-rename', 'Pencil'],
      b && ['Reset bone', 'rig-reset', 'RotateCcw', '', b.id],
      b && ['Remove bone…', 'rig-remove', 'Trash2', '', b.id],
      '-',
      ['Reset pose', 'rig-reset', 'PersonStanding'],
      ['Remove rig…', 'rig-remove', 'Trash2'],
    ]);
  },
  'rig-rename': () => {
    const l = cur();
    if (!l?.skeleton || !assertEditable(l)) return;
    const bone = selectedBone(l, readUI().bone2);
    if (!bone) return;
    inputDialog(
      'Rename bone',
      'Bone name',
      bone.name,
      (v) =>
        mutate(() => {
          bone.name = v.trim().slice(0, 44) || bone.name;
          labelBone(l, bone);
        }),
      { attrs: { maxLength: 44 } }
    );
  },
  'rig-remove': (v) => {
    const l = cur();
    if (l?.skeleton && assertEditable(l)) remove(l, v ? selectedBone(l, v) : undefined);
  },
  'rig-clear': () => {
    const l = cur();
    if (l?.skeleton && assertEditable(l))
      mutate(() => {
        delete l.skeleton!.weights;
      }, 'Automatic weights restored');
  },
  'rig-tracks': () => {
    const l = cur();
    if (!l?.skeleton) return;
    l.open = true;
    l.dopeClosed = false;
    publishDraft();
    measureTimeline();
    scrollToLayer(l.id);
  },
});
