import { makeCanvas } from '@/app/dom';
import { say } from '@/app/overlays';
import { safeName } from '@/engine/io';
import { chooseDestination, writeDestination, destinationMessage } from '@/engine/saveFile';

/** Capture art, never editor chrome. */
export async function proofPNG(
  src: HTMLCanvasElement | null,
  name: string,
  before?: HTMLCanvasElement | null,
  ratio = 50
) {
  if (!src) return;
  try {
    const target = await chooseDestination(safeName(name) + '-proof.png', 'png', 'image/png', 'Proof image');
    if (!target) return;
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
    const data = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    canvas.width = 1;
    if (!data) throw Error('Preview unavailable');
    await writeDestination(target, data);
    say(
      (target.kind === 'download' ? 'Download started: ' : 'Export saved: ') + destinationMessage(target),
      'FileDown'
    );
  } catch (error) {
    say('Could not export proof: ' + String(error), 'CircleAlert');
  }
}
