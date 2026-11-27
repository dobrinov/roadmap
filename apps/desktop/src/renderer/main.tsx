import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '@gantt/ui';
import '@gantt/ui/src/styles.css';
import { createDesktopPlatform } from './desktopPlatform';

document.body.classList.add('desktop', window.desktop.platform === 'darwin' ? 'mac' : 'other');

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App platform={createDesktopPlatform()} />
  </StrictMode>,
);
