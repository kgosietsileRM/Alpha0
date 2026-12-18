import { modal, say, closeDialog } from '@/app/overlays';
import { closeDrawer } from '@/app/workspace';
import { Icon } from '@/components/controls';
import { sources } from '@/engine/compositor';
import { importFiles, setRelink, EMBED_MB } from '@/engine/io';
import { go } from '@/engine/transport';
import { L, media, scene } from '@/state/access';
import { useEditor, readUI, workingProject } from '@/state/editor';
import { mutate } from '@/state/history';
import { MAX_FRAMES } from '@/timeline/duration';
import { scrollToLayer } from '@/timeline/viewport';
import { useState, useRef } from 'react';
import { ordered, pair, tracks } from './timing';
import { editableTeam, insertClip, replaceClip, sourceLength } from './ops';
import type { Placement } from './types';
import s from './Place.module.css';
const modes: Record<Placement, [string, string]> = {
  'Linked rows': ['Link2', 'Separate picture and sound rows. Move, trim and split together.'],
  Combined: ['AudioWaveform', 'Picture and waveform in one clip. Detach sound later.'],
  'Picture only': ['Film', 'Place video without sound.'],
  'Sound only': ['Volume2', 'Use only the soundtrack on an audio row.'],
};
let last: Placement = 'Linked rows';
function previousMode() {
  try {
    const value = localStorage.getItem('kinetic.videoMode');
    if (value && Object.hasOwn(modes, value)) last = value as Placement;
  } catch {}
  return last;
}
function remember(m: Placement) {
  last = m;
  try {
    localStorage.setItem('kinetic.videoMode', m);
  } catch {
    /* In-memory preference in a scripts-only viewer. */
  }
}
interface Request {
  asset?: string;
  at?: string;
  lane?: string;
  frame?: number;
  append?: boolean;
  replace?: string;
  next?: string[];
}
function VideoChoice({ initial: r }: { initial: Request }) {
  const media = useEditor((st) => st.project.media).filter((m) => m.type === 'video');
  const [id, select] = useState(r.asset ?? media.find((m) => sources[m.id]?.video)?.id ?? '');
  const [busy, wait] = useState(false);
  const [mode, setMode] = useState(previousMode);
  const [track, setTrack] = useState(r.lane ?? '');
  const [append, setAppend] = useState(!!r.append);
  const [ref, setRef] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const sc = scene(),
    m = media.find((m) => m.id === id),
    source = sources[id],
    sound = !!source?.channels;
  const value = sound ? mode : 'Picture only',
    audio = value === 'Sound only';
  const lanes = tracks(sc).filter((t) => t.kind === (audio ? 'audio' : 'video'));
  const lane = lanes.some((t) => t.id === track) ? track : '';
  const at =
    lane && append ? Math.max(0, ...ordered(sc, lane).map((t) => t.out)) : (r.frame ?? readUI().frame);
  const length = m ? sourceLength(m, sc) : 0;
  return (
    <div className={s.place}>
      <div className={s.head}>
        <label>
          Project video
          <select
            aria-label="Project video"
            name="asset"
            value={id}
            disabled={busy}
            onChange={(e) => select(e.target.value)}
            required
          >
            <option value="">Choose an asset…</option>
            {media.map((v) => (
              <option key={v.id} value={v.id} disabled={!sources[v.id]?.video}>
                {v.name}
                {!sources[v.id]?.video ? ' · offline' : ''}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="button" disabled={busy} onClick={() => input.current?.click()}>
          <Icon name="FolderOpen" size={15} />
          {busy ? 'Reading…' : 'Local file…'}
        </button>
        <input
          hidden
          aria-label="Import local video"
          ref={input}
          type="file"
          accept="video/*,.mp4,.webm,.mov"
          onChange={async (e) => {
            const f = e.currentTarget.files?.[0];
            e.currentTarget.value = '';
            if (!f) return;
            wait(true);
            try {
              await importFiles([f], (items) => {
                if (items[0]?.type === 'video') select(items[0].id);
              });
            } finally {
              wait(false);
            }
          }}
        />
      </div>
      {m && source?.video ? (
        <>
          <div className={s.preview}>
            <video src={source.video.src} muted playsInline controls preload="auto" />
            <div>
              <b>{m.name}</b>
              <span>
                {m.w} × {m.h} · {length}f · {(m.duration ?? 0).toFixed(2)}s
              </span>
              <span>
                {sound ? `${source.channels!.length} ch · ${source.sr! / 1000} kHz` : 'No decodable sound'}
              </span>
              <strong>
                <Icon name={m.linked ? 'Link' : 'HardDrive'} size={13} />
                {m.linked ? 'Linked · relink on open' : 'Embedded in project'}
              </strong>
            </div>
          </div>
          {r.replace ? (
            <p>
              Keep placement, transforms, masks and effects. Shorter sources trim the end without closing
              gaps. A linked soundtrack follows the picture.
            </p>
          ) : (
            <>
              {sound ? (
                <div className={s.modes}>
                  {(Object.keys(modes) as Placement[]).map((k) => (
                    <label key={k} data-on={k === value}>
                      <input
                        type="radio"
                        name="mode"
                        value={k}
                        checked={k === value}
                        onChange={() => setMode(k)}
                      />
                      <span>
                        <Icon name={modes[k][0]} size={15} />
                        {k}
                      </span>
                      <small>{modes[k][1]}</small>
                    </label>
                  ))}
                </div>
              ) : (
                <input type="hidden" name="mode" value="Picture only" />
              )}
              <div className={s.line}>
                <label>
                  Track
                  <select
                    aria-label="Destination track"
                    name="lane"
                    value={lane}
                    onChange={(e) => setTrack(e.target.value)}
                  >
                    <option value="">New {audio ? 'audio' : 'video'} track</option>
                    {lanes.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label key={at}>
                  Place at frame
                  <input
                    type="number"
                    name="frame"
                    min={0}
                    max={MAX_FRAMES - 1}
                    defaultValue={at}
                    readOnly={!!lane && append}
                    required
                  />
                </label>
              </div>
              {lane && (
                <label className={s.check}>
                  <input type="checkbox" checked={append} onChange={(e) => setAppend(e.target.checked)} />
                  Append to end of track
                </label>
              )}
              <div className={s.line} key={id}>
                <label>
                  Source in
                  <input type="number" name="start" min={0} max={length - 1} defaultValue={0} required />
                </label>
                <label>
                  Out · exclusive
                  <input type="number" name="end" min={1} max={length} defaultValue={length} required />
                </label>
              </div>
              {!audio && (
                <label className={s.check}>
                  <input
                    type="checkbox"
                    name="ref"
                    checked={ref}
                    onChange={(e) => setRef(e.target.checked)}
                  />
                  Reference only · exclude picture and sound from export
                </label>
              )}
            </>
          )}
        </>
      ) : (
        <div className={s.idle}>
          <Icon name="Clapperboard" size={32} />
          <b>{busy ? 'Decoding video and waveform…' : 'Choose a video to place'}</b>
          <p>
            Browser-supported formats such as MP4 or WebM. Importing also adds a copy to Assets. Files over{' '}
            {EMBED_MB} MiB stay linked on this device.
          </p>
        </div>
      )}
    </div>
  );
}
export function placeVideo(r: Request = {}) {
  closeDrawer();
  const original = scene();
  modal(r.replace ? 'Replace video' : 'Add video', <VideoChoice initial={r} />, {
    width: 478,
    icon: 'Clapperboard',
    ok: r.replace ? 'Replace' : 'Place clip',
    submit: (v) => {
      const m = media(v.asset);
      if (!m || !sources[m.id]?.video || scene() !== original) {
        say('Choose a local file or project video first', 'Info');
        return false;
      }
      if (r.replace) {
        const l = L(r.replace);
        if (!editableTeam(original, l)) return false;
        if (pair(l, original) && !sources[m.id].channels) {
          say('Choose a video with sound or unlink sound first', 'Info');
          return false;
        }
        mutate(() => replaceClip(original, l, m), 'Video replaced');
        return;
      }
      if (+v.end <= +v.start) {
        say('Source out must follow the in frame', 'Info');
        return false;
      }
      const mode = v.mode as Placement;
      if (sources[m.id]?.channels) remember(mode);
      mutate(
        () =>
          insertClip(m, {
            mode,
            frame: +v.frame,
            lane: v.lane,
            at: r.at,
            reference: !!v.ref,
            start: +v.start,
            end: +v.end,
          }),
        `Placed ${m.name}`
      );
      closeDialog();
      go(+v.frame);
      scrollToLayer(readUI().sel[0]);
      if (r.next?.length) placeVideo({ ...r, asset: r.next[0], next: r.next.slice(1) });
    },
  });
}
function Missing() {
  const items = useEditor((st) => st.project.media).filter((m) => m.linked && !sources[m.id]);
  return (
    <div className={s.place}>
      <p>
        Large files stay on your device. Choose the original for each offline source. You can also relink
        later from Assets.
      </p>
      {items.map((m) => (
        <label key={m.id} className={s.missing}>
          <Icon name="Link" />
          <div>
            <b>{m.name}</b>
            <small>
              {(m.linked!.bytes / 1048576).toFixed(1)} MiB · {m.type}
            </small>
          </div>
          <input
            type="file"
            aria-label={'Relink ' + m.name}
            accept={m.type + '/*'}
            onChange={async (e) => {
              const file = e.currentTarget.files?.[0];
              e.currentTarget.value = '';
              if (!file) return;
              setRelink(m.id);
              await importFiles([file]);
              if (!workingProject().media.some((m) => m.linked && !sources[m.id])) closeDialog();
            }}
          />
        </label>
      ))}
    </div>
  );
}
export function missingPrompt() {
  modal('Relink local media', <Missing />, {
    width: 455,
    icon: 'Unplug',
    ok: 'Continue offline',
    nocancel: true,
  });
}
