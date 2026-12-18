export type Anchor = (HTMLElement & { savedRect?: DOMRect }) | DOMRect | { x: number; y: number } | null;
export type Command = (value: string, source: Anchor, event: MouseEvent | null) => unknown;
const actions: Record<string, Command> = Object.create(null);
export function register(commands: Record<string, Command>) {
  Object.assign(actions, commands);
}

export function run(
  name: string,
  v: string | number = '',
  source: Anchor = null,
  event: MouseEvent | null = null
) {
  if (actions[name]) return actions[name](String(v ?? ''), source, event);
  console.warn('Unknown command', name);
}
