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

// The installers' names carry the version (Roadmap-0.2.0-mac.dmg), so the download buttons
// look up the latest release's files. Until that answers, or if it fails, they open the
// release page, where the files are listed.
const downloads = fetch('https://api.github.com/repos/dobrinov/roadmap/releases/latest')
  .then((r) => (r.ok ? r.json() : null))
  .then((release) => release?.assets ?? [])
  .catch(() => []);
let assets = [];
downloads.then((a) => { assets = a; });
document.addEventListener('click', (e) => {
  const link = e.target instanceof Element ? e.target.closest('a[data-asset]') : null;
  const file = link && assets.find((a) => a.name.endsWith(link.dataset.asset));
  if (file) link.href = file.browser_download_url;
}, true);
