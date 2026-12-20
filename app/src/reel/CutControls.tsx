import { setMode } from '@/timeline/viewport';
import { openDrawer } from '@/app/workspace';
import type { Layer, Scene } from '@/model/types';
import { sources } from '@/engine/compositor';
import { val } from '@/model/interpolate';
import { isClip, available, crossing, pair, laneId, tracks, handles, ordered } from './timing';
import { wipes, type Cut } from './types';
import { Action, Blank, Heading, Field, Line, List, Name, Param, Hint } from './Common';
import { selectScene, useEditor, selectLayer, patchUI } from '@/state/editor';
import { setValue, media } from '@/state/access';
import { run } from '@/commands/registry';
import { go } from '@/engine/transport';
import { MAX_FRAMES } from '@/timeline/duration';
import { placeVideo } from './Place';
import {
  applyFit,
  cutTarget,
  convertCut,
  detach,
  keepOverlap,
  makeCut,
  partner,
  linkMatched,
  patchClip,
  reorder,
  setReference,
  shiftTeam,
  squeeze,
  unlink,
} from './ops';
import { showEdit, showSounds, pickClip, desk } from './desk';
import { volumeKey } from './move';
import s from './Desk.module.css';
import c from './Cut.module.css';
import { cx } from '@/components/controls';

function Transition({ a, b, sc }: { a: Layer; b: Layer; sc: Scene }) {
  const room = available(a, b),
    via = room.overlap ? 'Overlap' : 'Handles',
    max = Math.min(3600, room.overlap || room.handles);
  const cut = b.reel?.cut?.from === a.id && b.reel.cut.via === via ? b.reel.cut : undefined;
  const audio = b.type === 'audio' || ((!!pair(b, sc) || !b.reel?.silent) && !!sources[b.src]?.channels);
  const change = (delta: Partial<Cut>) =>
    patchClip(b.id, (l) => {
      (l.reel ??= {}).cut = { ...(cut ?? makeCut(a, b, via, max, Math.min(8, max))), ...delta };
    });
  const scope = cut && crossing(sc, a, b, cut, b.type === 'audio');
  return (
    <section className={s.box} data-edit-transition={b.id}>
      <Heading
        icon="Blend"
        tail={
          cut && (
            <Action
              label="Remove transition"
              icon="X"
              small
              onClick={() =>
                patchClip(b.id, (l) => {
                  delete l.reel!.cut;
                })
              }
            />
          )
        }
      >
        Transition · {via}
      </Heading>
      <div className={c.pair}>
        <span>{a.name}</span>→<span>{b.name}</span>
      </div>
      <Line>
        <span className={s.badge}>{max}f available</span>
        <Hint>
          {room.gap
            ? `${room.gap}f gap`
            : room.overlap
              ? `${room.overlap}f overlap`
              : `Head ${room.head}f · tail ${room.tail}f`}
        </Hint>
      </Line>
      {room.gap > 0 ? (
        <Action
          icon="ArrowLeftToLine"
          label="Close gap to previous clip"
          onClick={() => patchClip(b.id, (l, scene) => shiftTeam(scene, l, -room.gap))}
        >
          Close gap
        </Action>
      ) : !max ? (
        <Hint>
          Trim the outgoing end and incoming start to leave spare frames, then butt the clips together. Or
          drag one over the other.
        </Hint>
      ) : !cut ? (
        <Action
          label="Add transition"
          icon="Plus"
          onClick={() => change(makeCut(a, b, via, Math.min(12, max), Math.min(8, max)))}
        >
          Add {via === 'Handles' ? 'fixed-cut transition' : 'overlap'}
        </Action>
      ) : (
        <>
          <List
            label="Transition placement"
            value={via}
            onSet={() => patchClip(b.id, (t, v) => convertCut(v, t))}
          >
            <option value="Handles">Fixed cut · use handles</option>
            <option value="Overlap">Overlap · trim edges</option>
          </List>
          {b.type === 'video' && (
            <>
              <List
                label="Picture transition"
                value={cut.kind}
                onSet={(v) => change({ kind: v as Cut['kind'] })}
                compact
              >
                {wipes.map((w) => (
                  <option key={w}>{w}</option>
                ))}
              </List>
              <Param
                label="Picture frames"
                min={0}
                max={max}
                value={Math.min(max, cut.picture)}
                onSet={(v) => change({ picture: v })}
              />
            </>
          )}
          {audio && (
            <>
              <List
                label="Crossfade curve"
                value={cut.curve}
                onSet={(v) => change({ curve: v as Cut['curve'] })}
                compact
              >
                <option>Equal power</option>
                <option>Linear</option>
              </List>
              <Param
                label="Audio frames"
                min={0}
                max={max}
                value={Math.min(max, cut.sound)}
                onSet={(v) => change({ sound: v })}
              />
            </>
          )}
          {scope && (
            <Line>
              <Action small label="Go to transition start" icon="StepBack" onClick={() => go(scope.start)} />
              <Hint>
                {scope.start} → {scope.end} · {via === 'Handles' ? 'cut stays fixed' : 'overlap'}
              </Hint>
              <Action small label="Go to transition end" icon="StepForward" onClick={() => go(scope.end)} />
            </Line>
          )}
        </>
      )}
    </section>
  );
}
export function VideoButtons({ l, sc }: { l: Layer; sc: Scene }) {
  const mate = pair(l, sc),
    video = l.type === 'video',
    match = partner(sc, l);
  const change = (fn: (t: Layer, sc: Scene) => void) => patchClip(l.id, fn);
  return (
    <>
      <Line className={s.wrap}>
        {mate && (
          <>
            <Action
              icon="Unlink"
              small
              label="Unlink picture and sound"
              onClick={() => change((t, v) => unlink(v, t))}
            >
              Unlink
            </Action>
            <Action
              label={video ? 'Select linked sound' : 'Select linked picture'}
              small
              icon={video ? 'AudioLines' : 'Film'}
              onClick={() => pickClip(mate.id)}
            >
              {video ? 'Sound' : 'Picture'}
            </Action>
          </>
        )}
        {match && (
          <Action
            small
            label="Link picture and sound"
            icon="Link2"
            disabled={l.lock || match.lock}
            onClick={() => change((t, v) => linkMatched(v, t))}
          >
            Link
          </Action>
        )}
        {!mate && !match && video && sources[l.src]?.channels && (
          <Action label="Detach audio" small icon="Unlink" onClick={() => change((t, v) => detach(v, t))}>
            Detach audio
          </Action>
        )}
        {(video || (!mate && l.reel?.reference)) && (
          <Action
            label="Reference only · not in export"
            on={!!l.reel?.reference}
            small
            icon="Scan"
            onClick={() => change((t, v) => setReference(t, v, !t.reel?.reference))}
          >
            Reference
          </Action>
        )}
        {video && (
          <Action
            label="Replace video"
            icon="Replace"
            small
            onClick={() => placeVideo({ asset: l.src, replace: l.id })}
          >
            Replace
          </Action>
        )}
      </Line>
      {l.reel?.reference && (
        <Hint>
          {video
            ? 'Reference only · visible for tracing, excluded from renders and mixes.'
            : 'Guide sound · excluded from the mix. Turn off Reference on the picture or unlink the rows to edit separately.'}
        </Hint>
      )}
    </>
  );
}
export function ClipPanel({ l }: { l?: Layer }) {
  const sc = useEditor(selectScene),
    f = useEditor((s) => s.ui.frame);
  if (!l || !isClip(l))
    return (
      <Blank icon="Clapperboard" title="Select a clip">
        <Hint>
          Trim an edge, drag shots into an overlap or draw on a waveform. Select a clip to edit its timing.
        </Hint>
        <Line>
          <Action label="Add video clip" icon="Film" onClick={() => placeVideo()}>
            Video
          </Action>
          <Action label="Open sounds" icon="AudioLines" onClick={() => showSounds()}>
            Sounds
          </Action>
        </Line>
      </Blank>
    );
  const video = l.type === 'video',
    asset = media(l.src),
    audio = video ? (pair(l, sc) ?? l) : l,
    ok = !!sources[audio.src]?.channels && !audio.reel?.silent,
    room = handles(l);
  const { a, b } = cutTarget(sc, l),
    lane = laneId(l),
    clips = ordered(sc, lane),
    ix = clips.indexOf(l);
  const edit = (fn: (t: Layer, s: Scene) => void) => patchClip(l.id, fn);
  const tr = (edge: 'in' | 'out', v: number) =>
    edit((t, s) => {
      squeeze(s, t, edge, v);
      keepOverlap(s, t);
    });
  const laneOptions = tracks(sc).filter((t) => t.kind === l.type);
  return (
    <div data-edit-selected={l.id}>
      <section className={s.box}>
        <Heading
          icon={l.lock ? 'Lock' : video ? 'Film' : 'AudioWaveform'}
          tail={
            <Action
              label="Lock clip"
              small
              icon={l.lock ? 'Lock' : 'LockOpen'}
              on={!!l.lock}
              onClick={() => run('layer-flag', l.id + ':lock')}
            />
          }
        >
          {video ? 'Video' : 'Audio'} clip <span className={c.length}>{l.out - l.in} f</span>
        </Heading>
        <Line>
          <Name
            value={l.name}
            label="Clip name"
            disabled={l.lock}
            onSet={(v) => v && edit((t) => (t.name = v))}
          />
          <Action
            icon="Sparkles"
            label="Clip effects"
            onClick={() => showEdit('Effects', { domain: video ? 'image' : 'audio' })}
          >
            FX
          </Action>
        </Line>
        {asset?.linked && (
          <Line>
            <span className={s.badge}>{sources[l.src] ? 'Linked file' : 'Media offline'}</span>
            <Action small icon="Link" label="Relink source" onClick={() => run('relink', l.src)}>
              Relink
            </Action>
          </Line>
        )}
        <VideoButtons l={l} sc={sc} />
        <Line>
          <Field
            label="Start"
            value={l.in}
            min={0}
            max={MAX_FRAMES - (l.out - l.in)}
            onSet={(v) =>
              edit((t, s) => {
                shiftTeam(s, t, v - t.in);
                keepOverlap(s, t);
              })
            }
          />
          <Field
            label="Trim in"
            min={Math.max(0, l.in - room.before)}
            max={l.out - 1}
            value={l.in}
            onSet={(v) => tr('in', v)}
          />
          <Field
            label="Trim out"
            min={l.in + 1}
            max={Math.min(MAX_FRAMES, l.out + room.after)}
            value={l.out}
            onSet={(v) => tr('out', v)}
          />
        </Line>
        <Line>
          <Action
            icon="ArrowLeft"
            small
            label="Swap earlier"
            disabled={!ix}
            onClick={() => reorder(l.id, -1)}
          />
          <List
            compact
            label="Move clip to track"
            value={lane}
            onSet={(v) =>
              edit((t, s) => {
                (t.reel ??= {}).lane = v;
                keepOverlap(s, t);
                desk({ lane: v });
              })
            }
          >
            {laneOptions.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </List>
          <Action
            icon="ArrowRight"
            small
            label="Swap later"
            disabled={ix === clips.length - 1}
            onClick={() => reorder(l.id, 1)}
          />
        </Line>
        {video && (
          <Line>
            {(['Fit', 'Fill', 'Actual'] as const).map((v) => (
              <Action label={v + ' picture'} small key={v} onClick={() => edit((t, s) => applyFit(t, s, v))}>
                {v}
              </Action>
            ))}
            <Action
              small
              label="Edit video mask"
              icon="Crop"
              onClick={() => {
                selectLayer(l.id);
                setMode('comp');
                patchUI({ rightOpen: true, section: 'masks' });
                if (innerWidth < 880) openDrawer('inspector');
              }}
            >
              Masks
            </Action>
          </Line>
        )}
      </section>
      {b && <Transition a={a} b={b} sc={sc} />}
      {ok && (
        <section className={s.box}>
          <Heading
            icon="Volume2"
            tail={
              <Action small label="Add volume key" icon="DiamondPlus" onClick={() => volumeKey(audio.id)} />
            }
          >
            {audio === l ? 'Clip audio' : 'Linked sound'}
          </Heading>
          <Param
            label="Level"
            unit="dB"
            min={-60}
            max={12}
            step={0.5}
            value={val(audio, 'level', f, sc)}
            onSet={(v) => patchClip(audio.id, (t) => setValue(t, 'level', v))}
          />
          <Param
            label="Pan"
            min={-100}
            max={100}
            value={val(audio, 'pan', f, sc)}
            onSet={(v) => patchClip(audio.id, (t) => setValue(t, 'pan', v))}
          />
          <Line>
            {(['fadeIn', 'fadeOut'] as const).map((fld, i) => (
              <Field
                key={fld}
                label={i ? 'Fade out' : 'Fade in'}
                unit="f"
                value={audio[fld] ?? 0}
                min={0}
                max={l.out - l.in}
                onSet={(v) => patchClip(audio.id, (t) => (t[fld] = v))}
              />
            ))}
          </Line>
          <Line className={cx(s.wrap)}>
            <Action
              label="Open clip in mixer"
              icon="SlidersHorizontal"
              onClick={() => showEdit('Mixer', { strip: laneId(audio) })}
            >
              Mixer
            </Action>
            <Action
              label="Edit audio effects"
              icon="Sparkles"
              onClick={() => {
                pickClip(audio.id);
                showEdit('Effects', { domain: 'audio' });
              }}
            >
              Audio FX
            </Action>
          </Line>
        </section>
      )}
    </div>
  );
}
