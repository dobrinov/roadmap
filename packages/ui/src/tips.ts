/**
 * Quick tooltips: any element with `data-tip` shows it on hover or keyboard focus. The tip is one element on the page
 * itself, placed by the window, so a scrolling chart or a dialog never cuts it off; it stays inside the window and
 * goes above its element when there's no room below.
 */
const installed = new WeakSet<Node>();

/**
 * Installs tips for a page, or for a chart embedded in a shadow root (the tip lives there, with its styles). `inside`
 * holds the tip when the theme's colours are set on an element rather than the page (the shared viewer).
 */
export function installTips(root: Document | ShadowRoot = document, inside?: HTMLElement) {
  if (typeof document === 'undefined' || installed.has(root)) return;
  installed.add(root);
  const home = inside ?? (root instanceof Document ? root.body : root);
  const on = root as unknown as { addEventListener: (t: string, f: (e: Event) => void, c?: boolean) => void };
  const tip = document.createElement('div');
  tip.className = 'tip';
  tip.setAttribute('role', 'tooltip');
  tip.hidden = true;
  let owner: HTMLElement | null = null;

  const hide = () => { owner = null; tip.hidden = true; };
  const show = (el: HTMLElement) => {
    const text = el.getAttribute('data-tip');
    if (!text || el.closest('.chart.busy')) return hide();
    if (!tip.isConnected) home.appendChild(tip);
    owner = el;
    tip.textContent = text;
    tip.hidden = false;
    const r = el.getBoundingClientRect();
    const t = tip.getBoundingClientRect();
    const gap = 8, edge = 8;
    const left = Math.min(Math.max(edge, r.left + r.width / 2 - t.width / 2), window.innerWidth - t.width - edge);
    const below = r.bottom + gap;
    const top = below + t.height > window.innerHeight - edge && r.top - gap - t.height >= edge ? r.top - gap - t.height : below;
    tip.style.left = `${left}px`;
    tip.style.top = `${top}px`;
  };
  const from = (e: Event) => (e.target instanceof Element ? e.target.closest<HTMLElement>('[data-tip]') : null);

  on.addEventListener('pointerover', (e) => { const el = from(e); if (el !== owner) { if (el) show(el); else hide(); } });
  on.addEventListener('focusin', (e) => { const el = from(e); if (el && el.matches(':focus-visible')) show(el); });
  on.addEventListener('focusout', (e) => { if (from(e) === owner) hide(); });
  on.addEventListener('pointerdown', hide, true);
  on.addEventListener('keydown', (e) => { if ((e as KeyboardEvent).key === 'Escape') hide(); }, true);
  window.addEventListener('scroll', hide, true);
  window.addEventListener('blur', hide);
  // A tip whose element went away (a popover closed under the pointer) goes with it.
  new MutationObserver(() => { if (owner && !owner.isConnected) hide(); }).observe(home, { childList: true, subtree: true });
}

