import { Fragment, type ClipboardEvent, type ReactNode } from 'react';
import { linkParts } from '@gantt/core';

/** http(s) links and bare www. addresses; trailing punctuation stays text. */
const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"']+/gi;

const anchor = (key: string | number, href: string, label: ReactNode, title?: string) => (
  <a key={key} href={href} target="_blank" rel="noopener noreferrer" className="text-link" title={title} onClick={(e) => e.stopPropagation()}>{label}</a>
);

/** Bare web addresses in plain text, as links. */
function bareLinks(text: string, at: number): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(URL_RE)) {
    let url = m[0];
    const start = m.index ?? 0;
    // Trailing punctuation is the sentence's, except a ")" that closes one in the address: …/Foo_(bar)
    while (/[.,;:!?)\]}'"]$/.test(url)) {
      if (url.endsWith(')') && (url.match(/\(/g)?.length ?? 0) >= (url.match(/\)/g)?.length ?? 0)) break;
      url = url.slice(0, -1);
    }
    if (start > last) out.push(text.slice(last, start));
    out.push(anchor(`${at}-${start}`, /^www\./i.test(url) ? `https://${url}` : url, url));
    last = start + url.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/**
 * Text with its links working: words linked as `[words](https://…)` show as linked words (as many as the text has),
 * and bare web addresses as links. All open in a new tab.
 */
export function Linkify({ text }: { text: string }) {
  const out: ReactNode[] = linkParts(text).flatMap((p, i): ReactNode[] => (p.href ? [anchor(i, p.href, p.text, p.href)] : bareLinks(p.text, i)));
  return <Fragment>{out}</Fragment>;
}

/**
 * Pasting an address over selected words links them: "[words](https://…)". Anything else pastes as usual.
 * For text boxes where a line for leaders is written.
 */
export function pasteLink(e: ClipboardEvent<HTMLTextAreaElement | HTMLInputElement>, set: (value: string) => void) {
  const el = e.currentTarget;
  const url = e.clipboardData.getData('text').trim();
  const [from, to] = [el.selectionStart ?? 0, el.selectionEnd ?? 0];
  if (from === to || !/^https?:\/\/\S+$/.test(url)) return;
  const words = el.value.slice(from, to);
  if (/[[\]\n]/.test(words)) return;
  e.preventDefault();
  set(`${el.value.slice(0, from)}[${words}](${url})${el.value.slice(to)}`);
}
