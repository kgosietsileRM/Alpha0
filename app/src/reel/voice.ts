import { audioGain, getAudio, mixAudio, stopSound } from '@/engine/audio';
import { paintPreview, sources } from '@/engine/compositor';
import { pause, go } from '@/engine/transport';
import { scene, L } from '@/state/access';
import { editor, readUI, workingProject, selectLayer, setFrame } from '@/state/editor';
import { mutate } from '@/state/history';
import { clamp, pad } from '@/model/math';
import { saveSound, stopAudition } from './synth';
import { prepareTake } from './nativeTake';
import { touch } from './mix';
import { insertClip, sourceLength } from './ops';
import { laneId } from './timing';
import { MAX_FRAMES } from '@/timeline/duration';
import type { Layer } from '@/model/types';
import type { Sound } from '@/engine/types';

export type Stage = 'Requesting' | 'Count in' | 'Lead-in' | 'Recording' | 'Saving';
export interface Readout {
  stage: Stage;
  peak: number;
  elapsed: number;
  remaining: number;
  frame: number;
  first: number;
  end: number;
}
export interface Take {
  first: number;
  end: number;
  lead: number;
  count: number;
  target?: string;
  name: string;
  monitor: boolean;
  device?: string;
  clean?: boolean;
}
export function selectTake(layer: Layer, id: string) {
  const m = workingProject().media.find((m) => m.id === id);
  if (!layer.reel?.takes?.includes(id) || !m || !sources[id]?.channels) return;
  const starts = layer.reel.takeStarts;
  if (starts) layer.offset = (layer.offset ?? 0) + (starts[layer.src] ?? 0) - (starts[id] ?? 0);
  layer.src = id;
  layer.srcLength = sourceLength(m, scene());
}
export function keepTake(t: Take, s: Sound, frames: number, bytes?: Uint8Array<ArrayBuffer>) {
  const last = L(t.target),
    index = (last?.reel?.takes?.length ?? 0) + 1;
  const name =
    last?.name ?? (t.name.trim() || 'Voice ' + pad(scene().layers.filter((l) => l.reel?.takes).length + 1));
  const m = saveSound(
    s,
    name + ' · Take ' + pad(index),
    'voice · take ' + index + ' · ' + name,
    undefined,
    bytes
  );
  if (last?.reel?.takes) {
    // An alternate recorded after trimming starts at the current edit,
    // not the head of the original media. Preserve both source offsets.
    const start = (last.offset ?? 0) + (last.reel.takeStarts?.[last.src] ?? 0);
    if (start) (last.reel.takeStarts ??= {})[m.id] = start;
    last.reel.takes.push(m.id);
    selectTake(last, m.id);
    selectLayer(last.id);
    return last;
  }
  const l = insertClip(m, { mode: 'Sound only', frame: t.first, end: frames });
  l.name = name;
  l.reel!.takes = [m.id];
  l.out = Math.min(MAX_FRAMES, l.in + frames);
  const channel = touch(scene(), laneId(l));
  channel.name = name;
  channel.route = 'dialogue';
  return l;
}
// This pass-through worklet copies only mono input. Its output remains
// silent, so an open microphone is never sent back to the speakers.
const capture = `class TakeInput extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer=new Float32Array(1024);
    this.n=0;
    this.active=true;
    this.port.onmessage=()=>{this.active=false;};
  }
  process(inputs){
    if(!this.active)return false;
    const a=inputs[0][0];
    if(!a)return true;
    for(let i=0;i<a.length;i++){
      if(!this.n)this.start=currentTime+i/sampleRate;
      this.buffer[this.n++]=a[i];
      if(this.n===1024){
        this.port.postMessage({time:this.start,samples:this.buffer},[this.buffer.buffer]);
        this.n=0;
        this.buffer=new Float32Array(1024);
      }
    }
    return true;
  }
}
registerProcessor('kinetic-mono-take',TakeInput);`;
const installed = new WeakSet<AudioContext>();
async function collector(ac: AudioContext, write: (data: Float32Array, when: number) => void) {
  if (ac.audioWorklet && typeof AudioWorkletNode !== 'undefined') {
    try {
      if (!installed.has(ac)) {
        // A file: origin makes a blob:null URL, which Chromium refuses as
        // a worklet script. The inline module has no external dependencies.
        try {
          await ac.audioWorklet.addModule('data:text/javascript;base64,' + btoa(capture));
        } catch {
          const url = URL.createObjectURL(new Blob([capture], { type: 'text/javascript' }));
          try {
            await ac.audioWorklet.addModule(url);
          } finally {
            URL.revokeObjectURL(url);
          }
        }
        installed.add(ac);
      }
      const node = new AudioWorkletNode(ac, 'kinetic-mono-take', {
        channelCount: 1,
        channelCountMode: 'explicit',
      });
      node.port.onmessage = (e) => write(e.data.samples, e.data.time);
      return {
        node,
        stop: () => {
          node.port.postMessage('stop');
          node.port.onmessage = null;
          node.port.close();
          node.disconnect();
        },
      };
    } catch {
      /* Some local-file viewers allow recording but not blob worklets. */
    }
  }
  const node = ac.createScriptProcessor(1024, 1, 1);
  node.onaudioprocess = (event) =>
    write(event.inputBuffer.getChannelData(0), ac.currentTime - event.inputBuffer.duration);
  return {
    node,
    stop: () => {
      node.onaudioprocess = null;
      node.disconnect();
    },
  };
}
/** The Web Audio clock drives the scene, backing and punch boundaries. A
 * take is committed exactly once and only after the input stream is closed. */
export class VoiceSession {
  private closed = false;
  private preparing = false;
  private cancelled = false;
  private stream?: MediaStream;
  private tap?: Awaited<ReturnType<typeof collector>>;
  private input?: MediaStreamAudioSourceNode;
  private speaker?: AudioBufferSourceNode;
  private timer = 0;
  private data?: Float32Array;
  private rate = 0;
  private firstTime = Infinity;
  private captured = 0;
  private peak = 0;
  private revision = editor().revision;
  private shot = scene();
  private samples = 0;
  private options: Take;
  private update: (v: Readout | null, error?: string, clip?: string) => void;
  constructor(t: Take, update: (v: Readout | null, error?: string, clip?: string) => void) {
    this.options = t;
    this.update = update;
  }
  private release() {
    this.closed = true;
    cancelAnimationFrame(this.timer);
    this.stream?.getTracks().forEach((track) => track.stop());
    this.input?.disconnect();
    this.tap?.stop();
    try {
      this.speaker?.stop();
      this.speaker?.disconnect();
    } catch {}
  }
  cancel(message?: string, silent = false) {
    if (this.closed) {
      if (!this.preparing) return;
      this.cancelled = true;
      this.preparing = false;
      if (!silent) this.update(null, message);
      return;
    }
    this.release();
    if (!silent) this.update(null, message);
  }
  async finish() {
    if (this.closed) return;
    const t = this.options,
      sc = this.shot;
    if (!this.data || !this.captured || !this.samples)
      return this.cancel('No input captured. Check the microphone and try again.');
    if (sc !== scene() || this.revision !== editor().revision)
      return this.cancel('The scene changed. Recording stopped.');
    this.release();
    const frames = t.target
      ? t.end - t.first
      : clamp(Math.round((this.captured / this.rate) * sc.fps), 1, t.end - t.first);
    const samples = this.data.slice(0, Math.round((frames * this.rate) / sc.fps));
    this.preparing = true;
    this.update({
      stage: 'Saving',
      peak: 0,
      elapsed: frames / sc.fps,
      remaining: 0,
      frame: t.first,
      first: t.first,
      end: t.end,
    });
    try {
      const { bytes, sound } = await prepareTake(samples, this.rate);
      if (this.cancelled) return;
      this.preparing = false;
      if (sc !== scene() || this.revision !== editor().revision) {
        this.update(null, 'The scene changed. Recording stopped.');
        return;
      }
      let id = '';
      mutate(() => {
        id = keepTake(t, sound, frames, bytes).id;
      }, 'Take saved · original kept');
      go(t.first);
      this.update(null, undefined, id);
    } catch (error) {
      if (this.cancelled) return;
      this.preparing = false;
      console.warn('Could not prepare recording.', error);
      this.update(null, 'Could not save the recording.');
    }
  }
  async start() {
    const { first, end, count, lead, monitor, target } = this.options;
    if (!navigator.mediaDevices?.getUserMedia)
      return this.cancel(
        'Microphone access needs a secure page or a local browser window. Open the downloaded editor, or import a recording in Sounds.'
      );
    stopAudition();
    pause();
    stopSound();
    const ac = getAudio();
    if (!ac) return this.cancel('This browser cannot start Web Audio.');
    const sc = this.shot,
      from = Math.max(first - lead, 0),
      fps = sc.fps;
    const sr = ac.sampleRate,
      max = Math.min(fps * 120, Math.floor((6e6 / sr) * fps));
    if (end <= first || first < 0 || end > sc.n || end - first > max)
      return this.cancel('Choose a take of 1 frame to ' + max + ' frames.');
    const old = L(target);
    if (
      old &&
      (old.remap ||
        old.reverse ||
        old.freeze != null ||
        (old.rate ?? 1) !== 1 ||
        (old.cycle && old.cycle !== 'None'))
    )
      return this.cancel(
        'This voice clip is retimed. Record a fresh punch range, or restore normal speed first.'
      );
    if (old && (old.lock || (old.reel?.takes?.length ?? 0) >= 128))
      return this.cancel('Unlock this clip or create a new take stack.');
    this.update({ stage: 'Requesting', peak: 0, elapsed: 0, remaining: count, frame: first, first, end });
    try {
      const granted = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: this.options.clean ?? true,
          noiseSuppression: this.options.clean ?? true,
          ...(this.options.device ? { deviceId: { exact: this.options.device } } : {}),
        },
        video: false,
      });
      if (this.closed) {
        granted.getTracks().forEach((t) => t.stop());
        return;
      }
      this.stream = granted;
      granted
        .getAudioTracks()[0]
        ?.addEventListener('ended', () => this.cancel('The microphone disconnected.'));
      if (ac.state !== 'running') await ac.resume();
      if (this.closed) return;
      this.input = ac.createMediaStreamSource(granted);
      this.rate = sr;
      const data = (this.data = new Float32Array(Math.round(((end - first) * sr) / fps)));
      const tap = await collector(ac, (a, when) => {
        if (this.closed) return;
        const offset = Math.round((when - this.firstTime) * sr);
        let peak = 0;
        for (let i = 0; i < a.length; i++) peak = Math.max(peak, Math.abs(a[i]));
        this.peak = Math.max(this.peak * 0.8, peak);
        const start = Math.max(0, -offset),
          stop = Math.min(a.length, data.length - offset);
        if (stop > start) {
          data.set(a.subarray(start, stop), offset + start);
          this.samples += stop - start;
          this.captured = Math.max(this.captured, offset + stop);
        }
      });
      if (this.closed) {
        tap.stop();
        return;
      }
      this.tap = tap;
      this.input.connect(tap.node);
      tap.node.connect(ac.destination);
      let backing: AudioBufferSourceNode | undefined;
      if (monitor && !readUI().mute) {
        const playback = old ? { ...sc, layers: sc.layers.filter((l) => l.id !== old.id) } : sc;
        const tracks = mixAudio(playback, from, end - from, 1, 32000),
          buf = ac.createBuffer(2, tracks[0].length, 32000);
        tracks.forEach((a, i) => buf.getChannelData(i).set(a));
        backing = this.speaker = ac.createBufferSource();
        backing.buffer = buf;
        backing.connect(audioGain ?? ac.destination);
      }
      const start = ac.currentTime + 0.1 + count;
      this.firstTime = start + (first - from) / fps;
      const finish = start + (end - from) / fps;
      backing?.start(start);
      const tick = () => {
        if (this.closed) return;
        if (scene() !== sc || editor().revision !== this.revision || editor().playing || document.hidden)
          return this.cancel('Recording stopped because playback or the scene changed.');
        const now = ac.currentTime;
        if (now >= finish + 0.075) {
          void this.finish();
          return;
        }
        const stage: Stage = now < start ? 'Count in' : now < this.firstTime ? 'Lead-in' : 'Recording';
        const frame = clamp(from + Math.floor((now - start) * fps), from, end - 1);
        if (frame !== readUI().frame) {
          setFrame(frame);
          paintPreview(true);
        }
        this.update({
          stage,
          frame,
          peak: this.peak,
          elapsed: Math.max(0, now - this.firstTime),
          remaining: Math.max(0, start - now - 0.1),
          first,
          end,
        });
        this.timer = requestAnimationFrame(tick);
      };
      tick();
    } catch (e) {
      const denied =
        e instanceof DOMException && (e.name === 'NotAllowedError' || e.name === 'SecurityError');
      this.cancel(
        denied
          ? 'Microphone access was blocked. Allow it in site settings, or open the downloaded editor locally.'
          : 'No usable microphone. Connect an input device, or import a file in Sounds.'
      );
    }
  }
}
