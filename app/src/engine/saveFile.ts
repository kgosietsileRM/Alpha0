import { isTauri } from '@tauri-apps/api/core';
import { save } from '@tauri-apps/plugin-dialog';
import { writeFile } from '@tauri-apps/plugin-fs';

/** A destination is selected before expensive rendering, but written only on success. */
type BrowserHandle = {
  name: string;
  createWritable: () => Promise<{
    write: (blob: Blob) => Promise<void>;
    close: () => Promise<void>;
    abort: () => Promise<void>;
  }>;
};
type SavePicker = (options: {
  suggestedName: string;
  types: { description: string; accept: Record<string, string[]> }[];
}) => Promise<BrowserHandle>;
export type Destination =
  | { kind: 'desktop'; path: string }
  | { kind: 'browser'; handle: BrowserHandle }
  | { kind: 'download'; name: string };

export async function chooseDestination(
  name: string,
  extension: string,
  mime: string,
  description: string
): Promise<Destination | null> {
  if (isTauri()) {
    const path = await save({
      title: `Save ${description}`,
      defaultPath: name,
      filters: [{ name: description, extensions: [extension] }],
    });
    return path ? { kind: 'desktop', path } : null;
  }
  const picker = (window as Window & { showSaveFilePicker?: SavePicker }).showSaveFilePicker;
  if (!picker) return { kind: 'download', name };
  try {
    const handle = await picker.call(window, {
      suggestedName: name,
      types: [{ description, accept: { [mime]: [`.${extension}`] } }],
    });
    return { kind: 'browser', handle };
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') return null;
    throw error;
  }
}

export async function writeDestination(target: Destination, blob: Blob): Promise<void> {
  if (target.kind === 'desktop') {
    await writeFile(target.path, new Uint8Array(await blob.arrayBuffer()));
  } else if (target.kind === 'browser') {
    const stream = await target.handle.createWritable();
    try {
      await stream.write(blob);
      await stream.close();
    } catch (error) {
      await stream.abort().catch(() => {});
      throw error;
    }
  } else {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = target.name;
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
}
export function destinationMessage(target: Destination): string {
  if (target.kind === 'desktop') return target.path;
  if (target.kind === 'browser') return target.handle.name;
  return `${target.name} · check your browser downloads`;
}
