/**
 * Links inside text: any words of a line, a reason or what leaders are asked for can point to a discussion or a
 * document, written `[words](https://…)`. A line can link to as many as it needs. Bare addresses stay links too.
 */
export const LINK_RE = /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g;

export interface TextPart { text: string; href?: string }

/** The text cut into plain words and linked words. */
export function linkParts(s: string): TextPart[] {
  const out: TextPart[] = [];
  let last = 0;
  for (const m of s.matchAll(LINK_RE)) {
    if (m.index! > last) out.push({ text: s.slice(last, m.index) });
    out.push({ text: m[1]!, href: m[2]! });
    last = m.index! + m[0].length;
  }
  if (last < s.length) out.push({ text: s.slice(last) });
  return out;
}

/** The words only, for a picture or a plain-text place: "[returned debits](https://…)" → "returned debits". */
export const plainText = (s: string) => s.replace(LINK_RE, '$1');

/** Slack's own link format: "<https://…|returned debits>". */
export const slackLinks = (s: string) => s.replace(LINK_RE, (_, words: string, url: string) => `<${url}|${words.replace(/[|<>]/g, ' ')}>`);

/** Every address a text links to, in order. */
export const linksIn = (s: string) => [...s.matchAll(LINK_RE)].map((m) => ({ label: m[1]!, url: m[2]! }));
