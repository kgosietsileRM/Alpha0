import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/styles/base.css';
import '@/commands/index';
import { replaceProject } from '@/engine/io';
import { useEditor } from '@/state/editor';
import { buildShowcase } from '@/showcase/showcase';
import { App } from './app/App';

// First run opens the Emberfall showcase film. Load it before the first render
// (as the old demo default was constructed) so no mounted screen reacts to
// a replacement project during startup.
try {
  const p = useEditor.getState().project;
  if (p.name === 'Untitled' && !p.scenes[p.root]?.layers.length)
    replaceProject(buildShowcase(), 'main', 48);
} catch (reason) {
  console.error('Unable to open the showcase film on startup', reason);
}

const root = createRoot(document.getElementById('root')!);
root.render(
  <StrictMode>
    <App />
  </StrictMode>
);
if (import.meta.hot) import.meta.hot.dispose(() => root.unmount());
