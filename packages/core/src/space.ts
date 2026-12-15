import { type Day, MONTHS, endOfMonth, formatIso, formatLong, ymd } from './dates';
import { parse, tokenize } from './parse';
import { type Issue, computeIssues, itemTitle, predecessors, sortIssues } from './checks';
import { dateChangeLine } from './changes';
import type { Brand, Diagnostic, Doc, Freeze, Initiative, Item, Phase, Rule } from './types';

/**
 * A company view: a `.planspace` file that lists several team plans.
 *
 *   space "Acme roadmap"
 *   today 2026-11-27
 *   team payments  payments-h2.plan  "Payments"
 *   team platform  platform.plan
 *   rule buffer 2w before ga             // optional: a rule for every team
 *   freeze "Holiday freeze" Dec 18 .. Jan 4   // optional: a release freeze for every team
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
  /** Rules for every team's work, on top of each team's own. */
  rules: Rule[];
  /** Release freezes for every team. */
  freezes: Freeze[];
  teams: TeamRef[];
  diagnostics: Diagnostic[];
}

const TEAM_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/i;
/** Lines a space shares with plans, read by the plan parser. */
const SHARED = ['plan', 'gantt', 'today', 'range', 'year', 'brand', 'rule', 'freeze'];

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
    if (SHARED.includes(head.text) || l.trim().startsWith('//')) return l;
    return '';
  });
  const base = parse(shared.join('\n'), opts);
  // A space has no phases of its own: whether a rule's phase exists is checked against the teams' plans.
  diagnostics.push(...base.diagnostics.filter((d) => !d.message.startsWith('rule: unknown phase')));

  lines.forEach((l, ln) => {
    const toks = tokenize(l);
    const head = toks[0];
    if (!head || head.quoted) return;
    if (head.text === 'space' || SHARED.includes(head.text)) return;
    if (head.text !== 'team') {
      diagnostics.push({ line: ln, severity: 'error', message: `Expected "team <id> <file>", got "${head.text}"` });
      return;
    }
    const id = toks[1]?.text;
    const path = toks[2]?.text;
    if (!id || toks[1]!.quoted || !TEAM_ID.test(id)) {
      diagnostics.push({ line: ln, severity: 'error', message: 'team needs a short id, e.g. team payments payments.roadmap' });
      return;
    }
    if (!path) {
      diagnostics.push({ line: ln, severity: 'error', message: `team ${id} needs the path of its .roadmap file` });
      return;
    }
    if (teams.some((t) => t.id === id)) {
      diagnostics.push({ line: ln, severity: 'error', message: `Team "${id}" is listed twice` });
      return;
    }
    const name = toks[3]?.quoted ? toks[3].text : undefined;
    teams.push({ id, path, name, line: ln });
  });

  return { title: base.title, today: base.today, range: base.range, yearStart: base.yearStart, brand: base.brand, rules: base.rules, freezes: base.freezes, teams, diagnostics };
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

/** A team id from a file name: "payments-h2.roadmap" → "payments-h2". */
export function teamIdFor(fileName: string, taken: Iterable<string> = []): string {
  const used = new Set(taken);
  const base = fileName.replace(/\.(roadmap|plan|gantt)$/i, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'team';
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
  /** Worth knowing but nothing is broken (e.g. two different "today"s). Unset: an error. */
  severity?: 'warning';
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
  /** Line of a logged date change in `doc` → the team and the line of that change in the team's plan. */
  dateChangeOrigin: Map<number, { team: string; line: number }>;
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
  if (opts.today === undefined) problems.push(...todayProblems(space, teams));
  if (space.range) out.push(`range ${formatIso(space.range.start)} .. ${formatIso(space.range.end)}`);
  // The company's year, else the first team's that sets one.
  const yearStart = space.yearStart || teams.find((t) => t.doc?.yearStart)?.doc?.yearStart || 0;
  if (yearStart) out.push(`year starts ${MONTHS[yearStart]}`);
  const b = space.brand;
  if (b.name) out.push(`brand name "${q(b.name)}"`);
  if (b.logo) out.push(`brand logo "${q(b.logo)}"`);
  if (b.accent) out.push(`brand accent ${b.accent}`);
  if (b.font) out.push(`brand font "${q(b.font)}"`);
  // Freezes: the company's, and any every team's plan has (the same name and dates), are for everyone; a team's own
  // goes under its plan's name, and a goal's under the goal.
  // What a team's freeze stops is written with the company's ids for that team's phases.
  const freezeLine = (f: Freeze, team?: string) => {
    const stops = f.stops && (team ? f.stops.map((id) => phaseIdOf.get(`${team}|${id}`) ?? id) : f.stops);
    return `freeze "${q(f.name)}" ${f.start === f.end ? formatIso(f.start) : `${formatIso(f.start)} .. ${formatIso(f.end)}`}${stops?.length ? ` stops ${stops.join(' ')}` : ''}`;
  };
  const freezeKey = (f: Freeze) => `${f.name.toLowerCase()}|${f.start}|${f.end}|${(f.stops ?? []).join(' ')}`;
  const loaded = teams.filter((t) => t.doc);
  const everyone = new Set(space.freezes.map(freezeKey));
  for (const f of loaded[0]?.doc?.freezes ?? []) {
    if (!f.visionIds && loaded.every((t) => t.doc!.freezes.some((g) => !g.visionIds && freezeKey(g) === freezeKey(f)))) everyone.add(freezeKey(f));
  }
  out.push('');

  // Phases: teams that share a phase (same id, colour and style) share one key entry.
  const phaseKey = (p: Phase) => `${p.id}|${p.color}|${p.style}|${p.anywhere}`;
  const canonical = new Map<string, string>();
  const phaseIdOf = new Map<string, string>(); // "<team>|<phase>" → company phase id
  const phaseLine = new Map<string, { at: number; required: boolean; text: string }>();
  for (const t of teams) {
    for (const p of t.doc?.phases ?? []) {
      let id = canonical.get(phaseKey(p));
      if (!id) {
        id = [...canonical.values()].includes(p.id) ? `${t.ref.id}${SEP}${p.id}` : p.id;
        canonical.set(phaseKey(p), id);
        const flags = [p.style, p.anywhere ? 'anywhere' : ''].filter(Boolean).join(' ');
        phaseLine.set(id, { at: out.length, required: p.required, text: `phase ${id} "${q(p.name)}" ${p.color} ${flags}` });
        out.push('');
      } else if (p.required) phaseLine.get(id)!.required = true;
      phaseIdOf.set(`${t.ref.id}|${p.id}`, id);
    }
  }
  // Required if any team that shares the phase requires it (so What to show reads like the plans). Missing-phase
  // notes stay with each team: companyIssues leaves them out.
  for (const l of phaseLine.values()) out[l.at] = `${l.text} ${l.required ? 'required' : 'optional'}`;
  out.push(...companyRules(space, teams, phaseIdOf, problems), '');
  const written = new Set<string>();
  for (const [f, team] of [...space.freezes.map((f) => [f, undefined] as const), ...loaded.flatMap((t) => t.doc!.freezes.filter((g) => !g.visionIds).map((g) => [g, t.ref.id] as const))]) {
    if (!everyone.has(freezeKey(f)) || written.has(freezeKey(f))) continue;
    written.add(freezeKey(f));
    out.push(freezeLine(f, team));
  }
  if (written.size) out.push('');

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
  const groups: Array<{ title: string; key: string; team: string; line: number; visionIds: string[]; entries: Array<{ t: TeamPlan; ini: Initiative }> }> = [];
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
      if (!g) { g = { title, key: norm(title), team: t.ref.id, line: -1, visionIds: [], entries: [] }; groups.push(g); }
      g.visionIds.push(v.id);
      for (const ini of v.initiatives) g.entries.push({ t, ini });
    }
  }

  let lastTeam: string | null = null;
  for (const g of groups) {
    // Each plan's name above its goals (kept in the text, so exports and presentations show it too).
    const tdoc = byTeam.get(g.team)?.doc;
    if (g.team !== lastTeam) {
      out.push(`section "${q(teamNames.get(g.team) ?? g.team)}"`);
      lastTeam = g.team;
      for (const f of tdoc?.freezes ?? []) if (!f.visionIds && !everyone.has(freezeKey(f))) out.push(freezeLine(f, g.team));
    }
    g.line = out.length;
    out.push(`# ${g.title}`);
    for (const f of tdoc?.freezes ?? []) if (f.visionIds?.some((id) => g.visionIds.includes(id))) out.push(freezeLine(f, g.team));
    for (const { t, ini } of g.entries) {
      const tdoc = t.doc!;
      let head = `## ${ini.title}`;
      if (ini.maybe) head += ini.maybe.start !== undefined ? ` maybe ${monthWindow(ini.maybe.start, ini.maybe.end!)}` : ' maybe';
      if (ini.window && !ini.maybe) head += ` ${formatIso(ini.window.start)} .. ${formatIso(ini.window.end)}`;
      if (ini.lanes || ini.laneCount) head += ` lanes${ini.lanes ? ` ${ini.lanes}` : ""}${ini.laneCount ? ` ${ini.laneCount}` : ""}`;
      if (ini.blocked) head += ` blocked "${q(ini.blocked.reason)}"`;
      if (ini.snoozed) head += ` snoozed until ${formatIso(ini.snoozed.until)} "${q(ini.snoozed.reason)}"`;
      iniAt.set(out.length, { team: t.ref.id, id: ini.id });
      out.push(head);
      // What it is and who may see it, so the high-level and external views of the company read the same as the team's.
      if (ini.description) out.push(`> ${ini.description}`);
      if (ini.public) out.push(`public "${q(ini.public)}"`);
      if (ini.internal) out.push('internal');
      for (const it of ini.items) {
        const phase = phaseIdOf.get(`${t.ref.id}|${it.phase}`) ?? it.phase;
        const milestone = tdoc.phaseById.get(it.phase)?.style === 'milestone';
        const when = milestone || it.start === it.end
          ? `${formatIso(it.start)}${it.tentative ? '?' : ''}`
          : `${formatIso(it.start)} .. ${it.softEnd ? '~' : ''}${formatIso(it.end)}${it.tentative ? '?' : ''}${it.latest !== undefined ? ` ~${formatIso(it.latest)}` : ''}`;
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
        if (it.also?.length) parts.push(`also ${it.also.join(' ')}`);
        if (it.done) parts.push('done');
        if (it.fixed) parts.push('fixed');
        if (it.accepted) parts.push(`accepted "${q(it.accepted)}"`);
        if (it.snoozed) parts.push(`snoozed until ${formatIso(it.snoozed.until)} "${q(it.snoozed.reason)}"`);
        out.push(parts.join(' '));
      }
    }
    out.push('');
  }

  // Each team's date log, under the company's: the company view's date log and "Dates that moved" slide.
  const changeAt = new Map<number, { team: string; line: number }>();
  for (const t of teams) {
    for (const c of t.doc?.dateChanges ?? []) {
      changeAt.set(out.length, { team: t.ref.id, line: c.line });
      out.push(dateChangeLine({ ...c, about: undefined, id: `${t.ref.id}${SEP}${c.id}` }));
    }
  }

  const text = out.join('\n');
  const doc = parse(text, { today, dateWarnings: false });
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
  const dateChangeOrigin = new Map<number, { team: string; line: number }>();
  for (const c of doc.dateChanges) { const o = changeAt.get(c.line); if (o) dateChangeOrigin.set(c.line, o); }
  return { doc, text, teams, teamOfVision, plans, teamNames, initiativeOrigin, dateChangeOrigin, problems };
}

/**
 * The company's rules: each team's own, and the space's (for every team), as `rule … for <team>` lines so each
 * applies to that team's work only. Links between teams are resolved in the company plan, so a buffer before one
 * team's launch counts the other team's work it waits on.
 */
function companyRules(space: Space, teams: TeamPlan[], phaseIdOf: Map<string, string>, problems: CompanyProblem[]): string[] {
  const days = new Map<string, number>(); // "<team> <company phase>" → the longest buffer asked for
  for (const r of space.rules) {
    if (!teams.some((t) => phaseIdOf.has(`${t.ref.id}|${r.phase}`))) {
      problems.push({ message: `The .planspace file, line ${r.line + 1}: rule: no team plan has a phase "${r.phase}"`, severity: 'warning' });
    }
  }
  for (const t of teams) {
    for (const r of [...space.rules, ...(t.doc?.rules ?? [])]) {
      const phase = phaseIdOf.get(`${t.ref.id}|${r.phase}`);
      if (!phase || r.kind !== 'buffer') continue;
      const key = `${t.ref.id} ${phase}`;
      days.set(key, Math.max(days.get(key) ?? 0, r.days));
    }
  }
  return [...days].map(([key, d]) => {
    const [team, phase] = key.split(' ');
    return `rule buffer ${d}d before ${phase} for ${team}`;
  });
}

/**
 * The company view has one "today". It is the planspace's, else the first plan's that sets one; say so when a plan
 * says otherwise, or its lateness and Today line won't match what that team sees.
 */
function todayProblems(space: Space, teams: TeamPlan[]): CompanyProblem[] {
  const first = teams.find((t) => t.doc?.today !== undefined);
  const today = space.today ?? first?.doc?.today;
  if (today === undefined) return [];
  const from = space.today !== undefined ? 'the company view’s today line' : `${first!.ref.name ?? first!.doc!.title ?? first!.ref.id}’s plan`;
  return teams.filter((t) => t.doc?.today !== undefined && t.doc.today !== today).map((t) => ({
    team: t.ref.id, severity: 'warning' as const,
    message: `${t.ref.path} says today is ${formatLong(t.doc!.today!)}, but the company view uses ${formatLong(today)} (from ${from}). Make the two today lines match, or remove the plan's.`,
  }));
}

/**
 * Issues in the company view. A clash between two teams is told to both: the team that waits sees it on its work,
 * and the team whose work it waits on sees "… puts <launch> (<team>) at risk" on theirs. Missing-phase notes are
 * left to each team's plan (the company's phases are the teams' put together).
 */
export function companyIssues(company: Company, today?: Day): Issue[] {
  const doc = company.doc;
  const issues = computeIssues(doc, today).filter((i) => i.kind !== 'missing-phase');
  const team = (id: string) => splitCompanyId(id)?.team;
  const named = (it: Item) => `${itemTitle(doc, it)} (${company.teamNames.get(team(it.id) ?? '') ?? team(it.id)})`;
  const mirrors: Issue[] = [];
  for (const i of issues) {
    const t = i.itemId ? doc.itemById.get(i.itemId) : undefined;
    if (!t || (i.kind !== 'dependency' && i.kind !== 'buffer')) continue;
    for (const s of causesOf(doc, i, t)) {
      if (team(s.id) === team(t.id)) continue;
      mirrors.push({
        ...i, id: `${i.id}-cause`, itemId: s.id, initiativeId: s.initiativeId, line: s.line, causeOf: i.id,
        title: i.kind === 'dependency' ? `${itemTitle(doc, s)} puts ${named(t)} at risk` : `${itemTitle(doc, s)} leaves too little buffer before ${named(t)}`,
      });
    }
  }
  return sortIssues([...issues, ...mirrors]);
}

/** The work a dependency or buffer issue on `t` comes from: the clashing item, or the latest of what comes before. */
function causesOf(doc: Doc, i: Issue, t: Item): Item[] {
  if (i.kind === 'dependency') {
    const s = i.causeItemId ? doc.itemById.get(i.causeItemId) : undefined;
    return s && s.id !== t.id ? [s] : [];
  }
  const preds = predecessors(doc, t);
  const last = Math.max(...preds.map((p) => p.end));
  return preds.filter((p) => p.end === last);
}
