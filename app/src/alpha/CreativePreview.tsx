import { useEffect, useRef, useState } from 'react';
import { paintPicture, sources } from '@/engine/compositor';
import { uid } from '@/model/math';
import { prop } from '@/model/tracks';
import { mixAudio } from '@/engine/audio';
import { makeLayer, makeScene } from '@/model/factory';
import { baseValue } from '@/model/interpolate';
import { compileGraph, evaluateGraph, type Program } from '@/nodes/evaluate';
import type { CreativePackage } from './creativePlugins';
import c from './CreativeDeveloper.module.css';
import { Range } from '@/components/FormControls';

/** An isolated throwaway scene: graph evaluation and painting use the Artist runtime. */
function previewScene(plugin: CreativePackage, photoId?: string) {
  const sc = makeScene('Plugin preview', 480, 320, 24, 96);
  const graph = structuredClone(plugin.graph);
  const group = { ...makeLayer('group', 'Preview graph', '', sc), nodeGraph: graph };
  const member = makeLayer(
    plugin.kind === 'vector' || (plugin.kind === 'photo' && photoId) ? 'shape' : 'solid',
    'Preview sample',
    '',
    sc
  );
  if (plugin.kind === 'photo' && photoId) {
    member.photo = { shape: 'Rectangle', w: 480, h: 320, asset: photoId, fit: 'Contain' };
    prop(member, 'width').v = 480;
    prop(member, 'height').v = 320;
  }
  member.folder = group.id;
  member.fill = plugin.kind === 'photo' ? '#808080' : '#f69167';
  sc.layers.push(group, member);
  for (const node of graph.nodes)
    if (node.kind === 'ref' || node.kind === 'layerPath') node.values.layer = member.id;
  return { sc, group };
}
export function CreativePreview({ plugin }: { plugin: CreativePackage }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const audio = useRef<AudioContext | null>(null);
  const [frame, setFrame] = useState(24);
  const [playing, setPlaying] = useState(false);
  const [photo, setPhoto] = useState(0);
  const sourceId = useRef(`alpha0_preview_${uid()}`);
  // Reuse one compiled preview scene per plugin/photo across ticks instead
  // of rebuilding the scene and recompiling the graph on every frame.
  const programCache = useRef<
    | {
        plugin: CreativePackage;
        key: string;
        scene: ReturnType<typeof previewScene>;
        program: Program;
      }
    | undefined
  >(undefined);
  const imageSequence = useRef(0);
  const [info, setInfo] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled || !canvas.current) return;
      try {
        const photoId = photo ? sourceId.current : undefined;
        if (
          !programCache.current ||
          programCache.current.plugin !== plugin ||
          programCache.current.key !== (photoId ?? '')
        ) {
          const scene = previewScene(plugin, photoId);
          programCache.current = {
            plugin,
            key: photoId ?? '',
            scene,
            program: compileGraph(scene.sc, scene.group),
          };
        }
        const { sc, group } = programCache.current.scene;
        const result = evaluateGraph(programCache.current.program, frame, {
          read: (layer, name, f, scene) => baseValue(layer, name, f, scene, 0, true),
        });
        const ctx = canvas.current.getContext('2d')!;
        ctx.clearRect(0, 0, canvas.current.width, canvas.current.height);
        if (plugin.kind === 'sound') {
          ctx.fillStyle = '#1d2026';
          ctx.fillRect(0, 0, canvas.current.width, canvas.current.height);
          ctx.strokeStyle = '#6dd7b7';
          ctx.lineWidth = 2;
          ctx.beginPath();
          const parts = result.audio.flatMap((bus) => bus.parts).filter((part) => part.frequency);
          for (let x = 0; x < canvas.current.width; x++) {
            const t = (x / canvas.current.width) * 0.04;
            const value = parts.reduce(
              (sum, part) =>
                sum + Math.sin(t * 2 * Math.PI * (part.frequency ?? 0)) * Math.min(0.2, Math.abs(part.gain)),
              0
            );
            const y =
              canvas.current.height / 2 - Math.max(-0.9, Math.min(0.9, value)) * canvas.current.height * 0.45;
            if (x === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();
          setInfo(`${parts.length} generated tone${parts.length === 1 ? '' : 's'} · illustrative waveform`);
        } else {
          for (const picture of result.images)
            paintPicture(canvas.current, picture, group, sc, frame, {}, true);
          setInfo(
            result.images.length ? 'Artist renderer · sample artwork' : 'Connect an output to see the sample.'
          );
        }
        const issues = [...result.issues.values()];
        setError(
          issues.length ? `${issues.length} node warning${issues.length === 1 ? '' : 's'}: ${issues[0]}` : ''
        );
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Preview unavailable');
      }
    }, 120);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [plugin, frame, photo]);
  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => setFrame((f) => (f + 6) % 96), 250);
    return () => window.clearInterval(timer);
  }, [playing]);
  useEffect(
    () => () => {
      imageSequence.current++;
      delete sources[sourceId.current];
      void audio.current?.close();
    },
    []
  );
  async function play() {
    try {
      const { sc } = previewScene(plugin);
      // Short, deliberately quiet audition using the same offline mixer as Artist export.
      const [left, right] = mixAudio(sc, frame, 24, 1, 24000);
      if (!audio.current) audio.current = new AudioContext();
      const context = audio.current;
      await context.resume();
      const buffer = context.createBuffer(2, left.length, 24000);
      buffer.copyToChannel(left, 0);
      buffer.copyToChannel(right, 1);
      const source = context.createBufferSource(),
        gain = context.createGain();
      source.buffer = buffer;
      gain.gain.value = 0.2;
      source.connect(gain);
      gain.connect(context.destination);
      source.start();
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Audio audition unavailable');
    }
  }
  return (
    <section className={c.preview} aria-label="Creative live preview">
      <strong>LIVE PREVIEW</strong>
      <canvas ref={canvas} width={240} height={160} aria-label="Creative preview output" />
      <label>
        Frame {frame}
        <Range
          ariaLabel="Preview frame"
          min={0}
          max={95}
          value={frame}
          onChange={setFrame}
        />
      </label>
      <button type="button" onClick={() => setPlaying((v) => !v)}>
        {playing ? 'Pause preview' : 'Play preview'}
      </button>
      {plugin.kind === 'photo' && (
        <>
          <label className={c.photoUpload}>
            Preview image (local only)
            <input
              aria-label="Choose preview image"
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                if (
                  !['image/png', 'image/jpeg', 'image/webp'].includes(file.type) ||
                  file.size > 10_000_000
                ) {
                  setError('Choose a PNG, JPEG or WebP under 10 MB.');
                  return;
                }
                const request = ++imageSequence.current;
                const url = URL.createObjectURL(file),
                  img = new Image();
                img.onload = () => {
                  URL.revokeObjectURL(url);
                  if (request !== imageSequence.current) return;
                  if (img.naturalWidth * img.naturalHeight > 24_000_000) {
                    setError('Preview image is too large.');
                    return;
                  }
                  sources[sourceId.current] = { img };
                  setPhoto((revision) => revision + 1);
                  setError('');
                };
                img.onerror = () => {
                  URL.revokeObjectURL(url);
                  if (request === imageSequence.current) setError('Could not read preview image.');
                };
                img.src = url;
              }}
            />
          </label>
          {photo > 0 && (
            <button
              type="button"
              onClick={() => {
                imageSequence.current++;
                delete sources[sourceId.current];
                setPhoto(0);
              }}
            >
              Use sample artwork
            </button>
          )}
        </>
      )}
      {plugin.kind === 'sound' && (
        <button type="button" onClick={() => void play()}>
          ▶ Audition 1 second
        </button>
      )}
      <small>{info}</small>
      {error && <small role="status">{error}</small>}
    </section>
  );
}
