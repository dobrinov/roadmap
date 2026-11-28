import { type Day, MONTHS, endOfMonth, formatIso, ymd } from './dates';
import { parse, tokenize } from './parse';
import type { Brand, Diagnostic, Doc, Initiative, Item, Phase } from './types';

/**
 * A company view: a `.planspace` file that lists several team plans.
 *
 *   space "Acme roadmap"
 *   today 2026-11-27
 *   team payments  payments-h2.plan  "Payments"
 *   team platform  platform.plan
 *
 * Team plans refer to each other with `after <team>:<id>`, where <id> is an
 * item id or an initiative (## heading) id in that team's plan.
 */

export interface TeamRef {
  id: string;
  /** Path of the team's .plan file, relative to the .planspace file. */
  path: string;
  name?: string;
  line: number;
}

export interface Space {
  title?: string;
  today?: Day;
  range?: { start: Day; end: Day };
  yearStart: number;
  brand: Brand;
  teams: TeamRef[];
  diagnostics: Diagnostic[];
}

const TEAM_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/i;

export function isSpacePath(path: string): boolean {
  return /\.(plan|gantt)space$/i.test(path);
}

export function parseSpace(text: string, opts: { today?: Day } = {}): Space {
  const lines = text.split(/\r?\n/);
  const teams: TeamRef[] = [];
  const diagnostics: Diagnostic[] = [];
  // Directives shared with plans (today, range, brand) go through the plan parser.
  const shared = lines.map((l) => {
    const head = tokenize(l)[0];
    if (!head || head.quoted) return l;
    if (head.text === 'space') return l.replace('space', 'plan');
    if (['plan', 'gantt', 'today', 'range', 'year', 'brand'].includes(head.text) || l.trim().startsWith('//')) return l;
    return '';
  });
  const base = parse(shared.join('\n'), opts);
  diagnostics.push(...base.diagnostics);

  lines.forEach((l, ln) => {
    const toks = tokenize(l);
    const head = toks[0];
    if (!head || head.quoted) return;
    if (['space', 'plan', 'gantt', 'today', 'range', 'year', 'brand'].includes(head.text)) return;
    if (head.text !== 'team') {
      diagnostics.push({ line: ln, severity: 'error', message: `Expected "team <id> <file>", got "${head.text}"` });
      return;
    }
    const id = toks[1]?.text;
    const path = toks[2]?.text;
    if (!id || toks[1]!.quoted || !TEAM_ID.test(id)) {
      diagnostics.push({ line: ln, severity: 'error', message: 'team needs a short id, e.g. team payments payments.plan' });
      return;
    }
    if (!path) {
      diagnostics.push({ line: ln, severity: 'error', message: `team ${id} needs the path of its .plan file` });
      return;
    }
    if (teams.some((t) => t.id === id)) {
      diagnostics.push({ line: ln, severity: 'error', message: `Team "${id}" is listed twice` });
      return;
    }
    const name = toks[3]?.quoted ? toks[3].text : undefined;
    teams.push({ id, path, name, line: ln });
  });

  return { title: base.title, today: base.today, range: base.range, yearStart: base.yearStart, brand: base.brand, teams, diagnostics };
}

/** Text for a new .planspace file. */
export function newSpaceText(title: string, teams: Array<{ id: string; path: string; name?: string }>): string {
  const w = Math.max(...teams.map((t) => t.id.length), 4) + 2;
  const q = (s: string) => (/[\s"]/.test(s) ? `"${s.replace(/"/g, "'")}"` : s);
  return [
    `space "${title.replace(/"/g, "'")}"`,
    '',
    ...teams.map((t) => `team ${t.id.padEnd(w)}${q(t.path)}${t.name ? `  "${t.name.replace(/"/g, "'")}"` : ''}`),
    '',
  ].join('\n');
}

/** A team id from a file name: "payments-h2.plan" → "payments-h2". */
export function teamIdFor(fileName: string, taken: Iterable<string> = []): string {
  const used = new Set(taken);
  const base = fileName.replace(/\.(plan|gantt)$/i, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'team';
  let id = base;
  for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
  return id;
}

export interface TeamPlan {
  ref: TeamRef;
  /** The team's parsed plan, or null when its file could not be read. */
  doc: Doc | null;
  error?: string;
}

export interface CompanyProblem {
  team?: string;
  message: string;
}

export interface Company {
  /** One plan holding every team, each plan's goals together and in the space's order; ids are "<team>--<id>". */
  doc: Doc;
  /** The same plan as text (used for HTML exports). */
  text: string;
  teams: TeamPlan[];
  /** Goal id → the team whose plan it comes from. */
  teamOfVision: Map<string, string>;
  /** Each plan that loaded, in order, with its name and its goals (ids in `doc`), for showing them grouped. */
  plans: Array<{ team: string; name: string; visionIds: string[] }>;
  /** Team id → the name shown for its plan. */
  teamNames: Map<string, string>;
  /** Company initiative id → the team and the initiative id in its own plan. */
  initiativeOrigin: Map<string, { team: string; id: string }>;
  problems: CompanyProblem[];
}

const SEP = '--';

/** Splits a company id ("payments--region-ga") into its team and the id in the team's plan. */
export function splitCompanyId(id: string): { team: string; id: string } | null {
  const k = id.indexOf(SEP);
  return k > 0 ? { team: id.slice(0, k), id: id.slice(k + SEP.length) } : null;
}

function monthWindow(start: Day, end: Day): string {
  const a = ymd(start);
  const b = ymd(end);
  if (a.date === 1 && end === endOfMonth(end)) {
    return `${MONTHS[a.month0]} ${a.year} .. ${MONTHS[b.month0]} ${b.year}`;
  }
  return `${formatIso(start)} .. ${formatIso(end)}`;
}

/** Combines team plans into one company plan. */
export function buildCompany(space: Space, teams: TeamPlan[], opts: { today?: Day } = {}): Company {
  const problems: CompanyProblem[] = [];
  const out: string[] = [];
  const iniAt = new Map<number, { team: string; id: string }>();
  const q = (s: string) => s.replace(/"/g, "'");

  out.push(`plan "${q(space.title ?? 'Company')}"`);
  const today = opts.today ?? space.today ?? teams.find((t) => t.doc?.today !== undefined)?.doc?.today;
  if (today !== undefined) out.push(`today ${formatIso(today)}`);
  if (space.range) out.push(`range ${formatIso(space.range.start)} .. ${formatIso(space.range.end)}`);
  // The company's year, else the first team's that sets one.
  const yearStart = space.yearStart || teams.find((t) => t.doc?.yearStart)?.doc?.yearStart || 0;
  if (yearStart) out.push(`year starts ${MONTHS[yearStart]}`);
  const b = space.brand;
  if (b.name) out.push(`brand name "${q(b.name)}"`);
  if (b.logo) out.push(`brand logo "${q(b.logo)}"`);
  if (b.accent) out.push(`brand accent ${b.accent}`);
  if (b.font) out.push(`brand font "${q(b.font)}"`);
  out.push('');

  // Phases: teams that share a phase (same id, colour and style) share one key entry.
  const phaseKey = (p: Phase) => `${p.id}|${p.color}|${p.style}|${p.anywhere}`;
  const canonical = new Map<string, string>();
  const phaseIdOf = new Map<string, string>(); // "<team>|<phase>" → company phase id
  for (const t of teams) {
    for (const p of t.doc?.phases ?? []) {
      let id = canonical.get(phaseKey(p));
      if (!id) {
        id = [...canonical.values()].includes(p.id) ? `${t.ref.id}${SEP}${p.id}` : p.id;
        canonical.set(phaseKey(p), id);
        const flags = [p.style, p.anywhere ? 'anywhere' : ''].filter(Boolean).join(' ');
        out.push(`phase ${id} "${q(p.name)}" ${p.color} ${flags} optional`);
      }
      phaseIdOf.set(`${t.ref.id}|${p.id}`, id);
    }
  }
  out.push('');

  const byTeam = new Map(teams.map((t) => [t.ref.id, t] as const));
  const lastItem = (items: Item[]) => items.reduce<Item | undefined>((a, x) => (!a || x.end >= a.end ? x : a), undefined);
  const resolveRef = (team: TeamPlan, ref: string): string | null => {
    const colon = ref.indexOf(':');
    if (colon < 0) return team.doc!.itemById.has(ref) ? `${team.ref.id}${SEP}${ref}` : null;
    const other = byTeam.get(ref.slice(0, colon));
    const id = ref.slice(colon + 1);
    if (!other?.doc) return null;
    if (other.doc.itemById.has(id)) return `${other.ref.id}${SEP}${id}`;
    const ini = other.doc.initiatives.find((i) => i.id === id);
    const last = ini && lastItem(ini.items);
    return last ? `${other.ref.id}${SEP}${last.id}` : null;
  };

  // Each plan's goals stay together (goals with the same name in two plans stay apart); each initiative remembers its plan.
  const teamNames = new Map<string, string>();
  const groups: Array<{ title: string; key: string; team: string; line: number; entries: Array<{ t: TeamPlan; ini: Initiative }> }> = [];
  const norm = (x: string) => x.toLowerCase().replace(/\s+/g, ' ').trim();
  for (const t of teams) {
    const name = (t.ref.name ?? t.doc?.title ?? t.ref.id).replace(/\s+\/\/.*/, '');
    teamNames.set(t.ref.id, name);
    if (!t.doc) {
      problems.push({ team: t.ref.id, message: `${name}: ${t.error ?? `could not read ${t.ref.path}`}` });
      continue;
    }
    for (const d of t.doc.diagnostics.filter((x) => x.severity === 'error')) {
      problems.push({ team: t.ref.id, message: `${t.ref.path}, line ${d.line + 1}: ${d.message}` });
    }
    for (const v of t.doc.visions) {
      if (!v.initiatives.length) continue;
      // Work written before any goal heading goes under the plan's own name.
      const title = (v.line >= 0 ? v.title : name).replace(/\s+\/\/.*/, '');
      let g = groups.find((x) => x.team === t.ref.id && x.key === norm(title));
      if (!g) { g = { title, key: norm(title), team: t.ref.id, line: -1, entries: [] }; groups.push(g); }
      for (const ini of v.initiatives) g.entries.push({ t, ini });
    }
  }

  let lastTeam: string | null = null;
  for (const g of groups) {
    // Each plan's name above its goals (kept in the text, so exports and presentations show it too).
    if (g.team !== lastTeam) { out.push(`section "${q(teamNames.get(g.team) ?? g.team)}"`); lastTeam = g.team; }
    g.line = out.length;
    out.push(`# ${g.title}`);
    for (const { t, ini } of g.entries) {
      const tdoc = t.doc!;
      let head = `## ${ini.title}`;
      if (ini.maybe) head += ini.maybe.start !== undefined ? ` maybe ${monthWindow(ini.maybe.start, ini.maybe.end!)}` : ' maybe';
      if (ini.window && !ini.maybe) head += ` ${formatIso(ini.window.start)} .. ${formatIso(ini.window.end)}`;
      if (ini.lanes) head += ` lanes ${ini.lanes}`;
      if (ini.blocked) head += ` blocked "${q(ini.blocked.reason)}"`;
      iniAt.set(out.length, { team: t.ref.id, id: ini.id });
      out.push(head);
      for (const it of ini.items) {
        const phase = phaseIdOf.get(`${t.ref.id}|${it.phase}`) ?? it.phase;
        const milestone = tdoc.phaseById.get(it.phase)?.style === 'milestone';
        const when = milestone || it.start === it.end
          ? `${formatIso(it.start)}${it.tentative ? '?' : ''}`
          : `${formatIso(it.start)} .. ${it.softEnd ? '~' : ''}${formatIso(it.end)}${it.tentative ? '?' : ''}`;
        const after: string[] = [];
        for (const ref of it.after) {
          const r = resolveRef(t, ref);
          if (r) after.push(r);
          else if (ref.includes(':')) problems.push({ team: t.ref.id, message: `${t.ref.path}, line ${it.line + 1}: after ${ref} — no such team, item or initiative` });
        }
        const parts = [phase, when, `${t.ref.id}${SEP}${it.id}`];
        if (it.label) parts.push(`"${q(it.label)}"`);
        if (it.by) parts.push(`by ${/\s/.test(it.by) ? `"${q(it.by)}"` : it.by}`);
        if (it.lane) parts.push(`lane ${it.lane}`);
        if (after.length) parts.push(`after ${after.join(' ')}`);
        if (it.done) parts.push('done');
        if (it.fixed) parts.push('fixed');
        out.push(parts.join(' '));
      }
    }
    out.push('');
  }

  const text = out.join('\n');
  const doc = parse(text, { today });
  for (const d of doc.diagnostics) problems.push({ message: `Company view, line ${d.line + 1}: ${d.message} (${doc.lines[d.line]?.trim()})` });
  doc.diagnostics = [];

  const initiativeOrigin = new Map<string, { team: string; id: string }>();
  for (const ini of doc.initiatives) {
    const o = iniAt.get(ini.line);
    if (o) initiativeOrigin.set(ini.id, o);
  }
  const teamOfVision = new Map<string, string>();
  const plans: Company['plans'] = [];
  for (const g of groups) {
    const v = doc.visions.find((x) => x.line === g.line);
    if (!v) continue;
    teamOfVision.set(v.id, g.team);
    let p = plans.find((x) => x.team === g.team);
    if (!p) { p = { team: g.team, name: teamNames.get(g.team) ?? g.team, visionIds: [] }; plans.push(p); }
    p.visionIds.push(v.id);
  }
  return { doc, text, teams, teamOfVision, plans, teamNames, initiativeOrigin, problems };
}
