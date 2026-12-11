import { Fragment, type ReactNode } from 'react';

/** http(s) links and bare www. addresses; trailing punctuation stays text. */
const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"']+/gi;

/** Text with every web address in it turned into a link that opens in a new tab. */
export function Linkify({ text }: { text: string }) {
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
    const href = /^www\./i.test(url) ? `https://${url}` : url;
    out.push(
      <a key={start} href={href} target="_blank" rel="noopener noreferrer" className="text-link" onClick={(e) => e.stopPropagation()}>{url}</a>,
    );
    last = start + url.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return <Fragment>{out}</Fragment>;
}
