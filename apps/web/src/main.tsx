import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '@gantt/ui';
import '@gantt/ui/src/styles.css';
import { createBrowserPlatform } from './browserPlatform';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App platform={createBrowserPlatform()} />
  </StrictMode>,
);
