import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '@gantt/ui';
import '@gantt/ui/src/styles.css';
import { createBrowserPlatform } from './browserPlatform';
import { createServerPlatform } from './serverPlatform';

// Built with VITE_ROADMAP_API (where the server's routes are), plans are shared through that server;
// without it they stay in this browser.
const apiBase = import.meta.env.VITE_ROADMAP_API as string | undefined;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App platform={apiBase ? createServerPlatform({ apiBase }) : createBrowserPlatform()} />
  </StrictMode>,
);
