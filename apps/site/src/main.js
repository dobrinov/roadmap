import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import source from './page.dc.html?raw';
import { loadPage } from './dc.js';

const { head, Page } = loadPage(source);
// Styles from the page's <helmet>; fonts are linked from index.html.
const holder = document.createElement('template');
holder.innerHTML = head;
holder.content.querySelectorAll('style').forEach((s) => document.head.appendChild(s));

createRoot(document.getElementById('app')).render(createElement(Page));

// The installers' names carry the version (Roadmap-0.2.1-mac.dmg), so the download buttons
// look up the latest release's files when they are clicked: a tab left open for days must not
// hand out the version that was current when it loaded. If the lookup fails, they open the
// release page, where the files are listed.
document.addEventListener('click', async (e) => {
  const link = e.target instanceof Element ? e.target.closest('a[data-asset]') : null;
  if (!link || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
  e.preventDefault();
  let url = link.href;
  try {
    const r = await fetch('https://api.github.com/repos/dobrinov/roadmap/releases/latest', { cache: 'no-store' });
    const release = r.ok ? await r.json() : null;
    const file = release?.assets?.find((a) => a.name.endsWith(link.dataset.asset));
    if (file) url = file.browser_download_url;
  } catch { /* offline or rate-limited: the release page still works */ }
  location.href = url;
});
