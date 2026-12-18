import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/styles/base.css';
import '@/commands/index';
import { App } from './app/App';

const root = createRoot(document.getElementById('root')!);
root.render(
  <StrictMode>
    <App />
  </StrictMode>
);
if (import.meta.hot) import.meta.hot.dispose(() => root.unmount());
