import { createRoot, type Root } from 'react-dom/client';
import { Viewer } from '@gantt/ui/src/Viewer';
import css from '@gantt/ui/src/styles.css?inline';
import type { SharedView } from '@gantt/ui/src/export';

declare global {
  interface Window { __GANTT__?: { text: string; logo?: string | null; theme?: 'light' | 'dark'; company?: boolean; view?: SharedView; deps?: boolean } }
}

function injectCss(target: Document | ShadowRoot) {
  const style = document.createElement('style');
  style.textContent = css;
  if (target instanceof Document) target.head.appendChild(style);
  else target.appendChild(style);
}

// 1) Exported HTML file: data is inlined in window.__GANTT__.
const data = window.__GANTT__;
const host = document.getElementById('gantt-root');
if (data && host) {
  injectCss(document);
  createRoot(host).render(<Viewer text={data.text} logo={data.logo} mode={data.theme ?? 'light'} company={!!data.company} view={data.view} allDeps={!!data.deps} />);
}

// 2) Embed: <plan-chart src="roadmap.roadmap"></plan-chart> (or the plan text inside the tag).
class PlanChart extends HTMLElement {
  private root?: Root;
  static get observedAttributes() { return ['src', 'theme']; }
  connectedCallback() { void this.render(); }
  attributeChangedCallback() { if (this.root) void this.render(); }
  disconnectedCallback() { this.root?.unmount(); this.root = undefined; }
  private async render() {
    const shadow = this.shadowRoot ?? this.attachShadow({ mode: 'open' });
    if (!this.root) {
      injectCss(shadow);
      const mount = document.createElement('div');
      mount.style.height = '100%';
      shadow.appendChild(mount);
      this.root = createRoot(mount);
    }
    if (!this.style.display) this.style.display = 'block';
    const src = this.getAttribute('src');
    let text = this.textContent ?? '';
    if (src) {
      try {
        const res = await fetch(src);
        text = await res.text();
      } catch {
        text = `plan "Could not load ${src}"`;
      }
    }
    const theme = this.getAttribute('theme') === 'dark' ? 'dark' : 'light';
    this.root.render(<Viewer text={text} logo={this.getAttribute('logo')} mode={theme} />);
  }
}
if (!customElements.get('plan-chart')) customElements.define('plan-chart', PlanChart);
// Older embeds used <gantt-chart>; keep them working.
if (!customElements.get('gantt-chart')) customElements.define('gantt-chart', class extends PlanChart {});
