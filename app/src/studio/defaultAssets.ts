// The demo artwork is imported the same way compositor.ts imports it, so the
// bundler keeps a single copy shared by both.
import cityUrl from '@/assets/city.webp';
import roadUrl from '@/assets/road.webp';
import riderUrl from '@/assets/rider.webp';
import scarfUrl from '@/assets/scarf.webp';
import gradientSkyUrl from '@/assets/defaults/gradient-sky.png?url';
import fadeUrl from '@/assets/defaults/fade-to-black.png?url';
import vignetteUrl from '@/assets/defaults/vignette.png?url';
import glowUrl from '@/assets/defaults/glow-dot.png?url';
import grainUrl from '@/assets/defaults/paper-grain.png?url';
import burstUrl from '@/assets/defaults/burst.svg?url';
import sparkleUrl from '@/assets/defaults/sparkle.svg?url';
import arrowUrl from '@/assets/defaults/curved-arrow.svg?url';
import blobUrl from '@/assets/defaults/blob.svg?url';
import frameUrl from '@/assets/defaults/frame.svg?url';
import dividerUrl from '@/assets/defaults/divider.svg?url';
import popUrl from '@/assets/defaults/pop.wav?url';
import clickUrl from '@/assets/defaults/click.wav?url';
import whooshUrl from '@/assets/defaults/whoosh.wav?url';
import riserUrl from '@/assets/defaults/riser.wav?url';
import cubeUrl from '@/assets/defaults/cube.glb?url';

/** Assets Alpha0 ships with the application, so a fresh project can be
 * dressed up immediately without registering any folders. They are shown as
 * the read-only “Alpha0 defaults” folder in the asset browser; inserting one
 * imports a normal copy into the project. The demo artwork doubles as
 * ready-made backdrops, and the rest is a small starter pack of overlays,
 * shapes, sounds and a placeholder model. */
export interface DefaultAssetEntry {
  name: string;
  url: string;
}
export const defaultAssetEntries: DefaultAssetEntry[] = [
  { name: 'sunset-city.webp', url: cityUrl },
  { name: 'highway.webp', url: roadUrl },
  { name: 'rider.webp', url: riderUrl },
  { name: 'scarf-cycle.webp', url: scarfUrl },
  { name: 'Gradient sky.png', url: gradientSkyUrl },
  { name: 'Fade to black.png', url: fadeUrl },
  { name: 'Vignette.png', url: vignetteUrl },
  { name: 'Glow dot.png', url: glowUrl },
  { name: 'Paper grain.png', url: grainUrl },
  { name: 'Burst.svg', url: burstUrl },
  { name: 'Sparkle.svg', url: sparkleUrl },
  { name: 'Curved arrow.svg', url: arrowUrl },
  { name: 'Blob.svg', url: blobUrl },
  { name: 'Frame.svg', url: frameUrl },
  { name: 'Divider.svg', url: dividerUrl },
  { name: 'Pop.wav', url: popUrl },
  { name: 'Click.wav', url: clickUrl },
  { name: 'Whoosh.wav', url: whooshUrl },
  { name: 'Riser.wav', url: riserUrl },
  { name: 'Cube.glb', url: cubeUrl },
];
