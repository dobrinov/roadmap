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
