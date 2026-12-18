import { say } from '@/app/overlays';
import { chooseDestination, destinationMessage, writeDestination } from './saveFile';

/** Pick a destination for small, already-encoded exports, with browser fallback. */
export async function exportFile(blob: Blob, name: string): Promise<boolean> {
  const extension = name.split('.').pop()?.toLowerCase() || 'bin';
  try {
    const target = await chooseDestination(
      name,
      extension,
      blob.type || 'application/octet-stream',
      'Export'
    );
    if (!target) return false;
    await writeDestination(target, blob);
    say(`Exported · ${destinationMessage(target)}`);
    return true;
  } catch (error) {
    say(`Export failed: ${error instanceof Error ? error.message : String(error)}`, 'CircleAlert');
    return false;
  }
}
