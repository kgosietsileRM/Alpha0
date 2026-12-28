import { say } from '@/app/overlays';
import { chooseDestination, destinationResultMessage, writeDestination } from './saveFile';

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
    const result = await writeDestination(target, blob);
    if (result === 'cancelled') return false;
    say(destinationResultMessage(target, result), 'FileDown');
    return true;
  } catch (error) {
    say(`Export failed: ${error instanceof Error ? error.message : String(error)}`, 'CircleAlert');
    return false;
  }
}
