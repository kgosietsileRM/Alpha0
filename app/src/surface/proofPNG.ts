import { makeCanvas } from '@/app/dom';
import { say } from '@/app/overlays';
import { download, safeName } from '@/engine/io';

/** Capture art, never editor chrome. Replace the compared pixels on the left
 * (rather than compositing over them) so transparent materials stay clear. */
export function proofPNG(
  src: HTMLCanvasElement | null,
  name: string,
  before?: HTMLCanvasElement | null,
  ratio = 50
) {
  if (!src) return;
  const { width, height } = src,
    canvas = makeCanvas(width, height),
    g = canvas.getContext('2d')!;
  g.drawImage(src, 0, 0);
  if (before) {
    const limit = Math.round(width * ratio * 0.01);
    g.clearRect(0, 0, limit, height);
    g.beginPath();
    g.rect(0, 0, limit, height);
    g.clip();
    g.drawImage(before, 0, 0, width, height);
  }
  canvas.toBlob((data) => {
    canvas.width = 1;
    if (data) download(data, safeName(name) + '-proof.png');
    else say('Preview unavailable', 'Info');
  }, 'image/png');
}
