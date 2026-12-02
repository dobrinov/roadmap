import { useEffect, useState } from 'react';
import { type Person, type Team, initialsOf } from '@gantt/core';
import type { Platform } from '../platform';

/** Avatar colours: calm, readable with white initials, told apart by lightness as well as hue. */
const COLORS = ['#18181b', '#0e7490', '#9a3412', '#6d28d9', '#be185d', '#15803d', '#1d4ed8', '#b45309'];

/** The same colour for a person every time. */
export function colorOf(id: string): string {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return COLORS[h % COLORS.length]!;
}

/** Turns each person's photo reference (a path next to the plan, or a URL) into something an <img> can show. */
export function usePhotos(platform: Platform, path: string, people: Person[]): Record<string, string> {
  const [urls, setUrls] = useState<Record<string, string>>({});
  const key = people.map((p) => `${p.id}=${p.photo ?? ''}`).join('|');
  useEffect(() => {
    let live = true;
    void Promise.all(people.filter((p) => p.photo).map(async (p) => [p.id, await platform.resolveAsset(path, p.photo!).catch(() => null)] as const))
      .then((pairs) => {
        if (!live) return;
        const out: Record<string, string> = {};
        for (const [id, url] of pairs) if (url) out[id] = url;
        setUrls(out);
      });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [platform, path, key]);
  return urls;
}

export function Avatar({ person, name, photo, size = 32 }: { person?: Person; name?: string; photo?: string; size?: number }) {
  const label = person?.name ?? name ?? '?';
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [photo]);
  const style = { width: size, height: size, fontSize: Math.round(size * 0.36) };
  if (photo && !broken) return <img className="avatar" src={photo} alt="" style={style} onError={() => setBroken(true)} />;
  return <span className="avatar" aria-hidden="true" style={{ ...style, background: colorOf(person?.id ?? label) }}>{initialsOf(label)}</span>;
}

/** The person you are in this plan's team: matched by the name in your settings. */
export function meIn(team: Team, yourName?: string): Person | undefined {
  const n = yourName?.trim().toLowerCase();
  return n ? team.people.find((p) => p.name.trim().toLowerCase() === n) : undefined;
}

/** A person's name for a `by` id, or the id itself when they're not in the team (any more). */
export function nameOf(team: Team, id?: string): string | undefined {
  if (!id) return undefined;
  return team.people.find((p) => p.id === id)?.name ?? id;
}
