import { type Day, MONTHS, dayFromYMD, isMonthToken, monthIndex, parseIso, ymd } from './dates';
import { type Token, slugify, tokenize } from './parse';
import { replaceLines } from './edit';
import type { Doc } from './types';

/**
 * The team, the work log and the weekly updates that were sent, all kept in the plan file so they travel with it.
 *
 * ```
 * person maya  "Maya Rossi"  title "Engineering lead"  role "Lead"  photo "photos/maya.jpg"
 * person chris "Chris Bell"  title "VP Operations"  role "Sponsor"  update
 * role "Compliance reviewer"
 *
 * ## Slot engine rebuild
 * lead "maya"
 *
 * // Work log. Delete a line to take it out.
 * note delivered  on Dec 2 2026  by maya  about slot-engine-rebuild as "Slot engine rebuild"  "Capacity model is live"
 * note problem  on Dec 2 2026  by alex  about electric-vans as "Electric vans"  "Vans arrive late Feb"  need "Lease approval"
 * note delivered  on Dec 2 2026  by sam  goal delivery as "Delivery"  "All depots on the new rota"
 * note happened  on Dec 1 2026  topic "Operations"  "Release freeze confirmed"
 * note risk  on Dec 3 2026  about electric-vans as "Electric vans"  "Lease approval may slip past the freeze"  doing "Asked finance for an answer by Friday"  context "Finance meets monthly."  source "https://example.com/thread" "Lease thread"
 * sent  on Dec 4 2026  "Driver app is live everywhere"  status electric-vans at-risk  status slot-engine-rebuild watch
 * ```
 *
 * `person` and `role` lines sit with the header lines; `note` and `sent` lines at the end of the file, with the log of
 * date changes. A plan may have a phase called `note` or `person`: those lines have a date after the word, so they
 * never look like these.
 */

export type NoteKind = 'delivered' | 'problem' | 'risk' | 'happened' | 'decided';
export const NOTE_KINDS: NoteKind[] = ['delivered', 'problem', 'risk', 'happened', 'decided'];

/** Problems and risks stay open until marked resolved, whenever they were logged. */
export const isConcern = (kind: string): boolean => kind === 'problem' || kind === 'risk';

/** A link to where a note came from: a Slack thread, a pull request, a ticket. */
export interface NoteSource {
  url: string;
  label?: string;
}

export type UpdateStatus = 'on-track' | 'watch' | 'at-risk' | 'done';
export const STATUSES: UpdateStatus[] = ['on-track', 'watch', 'at-risk', 'done'];
export const STATUS_NAMES: Record<UpdateStatus, string> = { 'on-track': 'On track', watch: 'Watch', 'at-risk': 'At risk', done: 'Done' };

/** The roles a plan starts with. A plan's own `role` lines replace them. */
export const DEFAULT_ROLES = ['Sponsor', 'Owner', 'Lead', 'Contributor', 'Stakeholder'];

export interface Person {
  /** Short id, used by `by` on log lines and `lead` under initiatives. */
  id: string;
  name: string;
  /** Job title, free text. */
  title?: string;
  /** Role on this project: one of the plan's roles. */
  role?: string;
  /** An image path (relative to the plan) or URL. */
  photo?: string;
  /** Gets the weekly update. */
  update?: boolean;
  line: number;
}

export interface Note {
  kind: NoteKind;
  /** The day it was logged. */
  on: Day;
  /** The person (id) who logged it. */
  by?: string;
  /** The initiative it is about (its id), with its name when logged, so a rename or removal still reads. */
  about?: string;
  aboutName?: string;
  /** A whole goal it is about (its id), when it isn't one initiative. Its name when logged is in `aboutName`. */
  goal?: string;
  /** Not on the roadmap: a free topic such as "Incidents". */
  topic?: string;
  text: string;
  /** For a problem or risk: what would help, and from whom. */
  need?: string;
  /** For a problem or risk: what we are doing about it. */
  doing?: string;
  /** For a problem or risk: it's sorted. */
  resolved?: boolean;
  /** Background for someone who wasn't there: why it matters, how it came about. Often written by Claude. */
  context?: string;
  /** Where it came from. */
  sources?: NoteSource[];
  line: number;
}

export interface SentUpdate {
  /** The day it was marked as sent. */
  on: Day;
  /** The week it reported on (its Monday): `week <day>`. Older lines don't say: theirs is the week before they were sent. */
  week?: Day;
  headline?: string;
  /** Each initiative's status (by id) as sent. */
  statuses: Record<string, UpdateStatus>;
  line: number;
}

export interface Team {
  people: Person[];
  /** The plan's roles: its `role` lines, or the defaults. */
  roles: string[];
  /** The plan has its own `role` lines. */
  ownRoles: boolean;
}

export const LOG_HEADER = '// Work log. Delete a line to take it out.';

/** Text inside `"…"` can't hold a straight quote or a line break. */
const quotable = (s: string) => s.replace(/"/g, '\'').replace(/\s+/g, ' ').trim();
const q = (s: string) => `"${quotable(s)}"`;

/** "Dec 2 2026": a full date, so log lines never depend on the plan's range. */
export function fullDate(day: Day): string {
  const { year, month0, date } = ymd(day);
  return `${MONTHS[month0]} ${date} ${year}`;
}

/** A full date at token i ("Dec 2 2026" or "2026-12-02"). */
function dateAt(toks: Token[], i: number): { day: Day; next: number } | null {
  const t = toks[i];
  if (!t || t.quoted) return null;
  const iso = parseIso(t.text);
  if (iso !== null) return { day: iso, next: i + 1 };
  const d = toks[i + 1];
  const y = toks[i + 2];
  if (!isMonthToken(t.text) || !d || !y || !/^\d{1,2}$/.test(d.text) || !/^\d{4}$/.test(y.text)) return null;
  return { day: dayFromYMD(+y.text, monthIndex(t.text), +d.text), next: i + 3 };
}

const ID_RE = /^[a-z0-9][a-z0-9-]*$/i;

/** Whether a line is one of these (and not a phase that happens to be called `note` or `person`). */
export function worklogLine(line: string): 'person' | 'role' | 'note' | 'sent' | null {
  const toks = tokenize(line);
  const h = toks[0];
  if (!h || h.quoted) return null;
  if (h.text === 'person' && toks[1] && !toks[1].quoted && ID_RE.test(toks[1].text) && toks[2]?.quoted) return 'person';
  if (h.text === 'role' && toks[1]?.quoted && toks.length === 2) return 'role';
  // `note moved …` is a date change: a line of the log too, read by the parser into the plan's date changes.
  if (h.text === 'note' && toks[1] && !toks[1].quoted && ((NOTE_KINDS as string[]).includes(toks[1].text) || toks[1].text === 'moved')) return 'note';
  if (h.text === 'sent' && toks[1]?.text === 'on' && !toks[1].quoted) return 'sent';
  return null;
}

/** `lead "maya"` under an initiative heading: who leads it. */
export function leadLine(line: string): string | null {
  const toks = tokenize(line);
  return toks[0]?.text === 'lead' && !toks[0].quoted && toks[1]?.quoted && toks.length === 2 ? toks[1].text.trim() : null;
}

export function readTeam(doc: Doc): Team {
  const people: Person[] = [];
  const own: string[] = [];
  doc.lines.forEach((l, line) => {
    const kind = worklogLine(l);
    if (kind === 'role') own.push(tokenize(l)[1]!.text.trim());
    if (kind !== 'person') return;
    const toks = tokenize(l);
    const p: Person = { id: toks[1]!.text, name: toks[2]!.text.trim(), line };
    for (let k = 3; k < toks.length; k++) {
      const t = toks[k]!;
      const val = toks[k + 1]?.quoted ? toks[k + 1]!.text.trim() : undefined;
      if (t.quoted) continue;
      if (t.text === 'update') p.update = true;
      else if (val !== undefined && (t.text === 'title' || t.text === 'role' || t.text === 'photo')) { if (val) p[t.text] = val; k++; }
    }
    people.push(p);
  });
  const roles = own.length ? [...new Set(own.filter(Boolean))] : [...DEFAULT_ROLES];
  return { people, roles, ownRoles: own.length > 0 };
}

export function readNotes(doc: Doc): Note[] {
  const out: Note[] = [];
  doc.lines.forEach((l, line) => {
    if (worklogLine(l) !== 'note') return;
    const toks = tokenize(l);
    if (toks[1]!.text === 'moved') return;
    let on: Day | undefined;
    const n: Partial<Note> = { kind: toks[1]!.text as NoteKind, line };
    for (let k = 2; k < toks.length; k++) {
      const t = toks[k]!;
      const val = toks[k + 1]?.quoted ? toks[k + 1]!.text.trim() : undefined;
      if (t.quoted) { if (n.text === undefined) n.text = t.text.trim(); continue; }
      if (t.text === 'on') { const d = dateAt(toks, k + 1); if (d) { on = d.day; k = d.next - 1; } }
      else if (t.text === 'by' && toks[k + 1] && !toks[k + 1]!.quoted) { n.by = toks[k + 1]!.text; k++; }
      else if (t.text === 'about' && toks[k + 1] && !toks[k + 1]!.quoted) { n.about = toks[k + 1]!.text; k++; }
      else if (t.text === 'goal' && toks[k + 1] && !toks[k + 1]!.quoted) { n.goal = toks[k + 1]!.text; k++; }
      else if (t.text === 'as' && val !== undefined) { n.aboutName = val; k++; }
      else if (t.text === 'topic' && val !== undefined) { if (val) n.topic = val; k++; }
      else if (t.text === 'need' && val !== undefined) { if (val) n.need = val; k++; }
      else if (t.text === 'doing' && val !== undefined) { if (val) n.doing = val; k++; }
      else if (t.text === 'context' && val !== undefined) { if (val) n.context = val; k++; }
      else if (t.text === 'source' && val !== undefined) {
        // `source "url"`, or `source "url" "label"`.
        const label = toks[k + 2]?.quoted ? toks[k + 2]!.text.trim() : undefined;
        if (val) (n.sources ??= []).push(label ? { url: val, label } : { url: val });
        k += label !== undefined ? 2 : 1;
      }
      else if (t.text === 'resolved') n.resolved = true;
    }
    if (on === undefined || !n.text) return;
    out.push({ ...n, on, text: n.text } as Note);
  });
  return out;
}

export function readSent(doc: Doc): SentUpdate[] {
  const out: SentUpdate[] = [];
  doc.lines.forEach((l, line) => {
    if (worklogLine(l) !== 'sent') return;
    const toks = tokenize(l);
    const d = dateAt(toks, 2);
    if (!d) return;
    const s: SentUpdate = { on: d.day, statuses: {}, line };
    for (let k = d.next; k < toks.length; k++) {
      const t = toks[k]!;
      if (t.quoted) { if (s.headline === undefined && t.text.trim()) s.headline = t.text.trim(); continue; }
      if (t.text === 'week') { const w = dateAt(toks, k + 1); if (w) { s.week = w.day; k = w.next - 1; continue; } }
      const id = toks[k + 1]?.text;
      const st = toks[k + 2]?.text as UpdateStatus | undefined;
      if (t.text === 'status' && id && st && STATUSES.includes(st)) { s.statuses[id] = st; k += 2; }
    }
    out.push(s);
  });
  return out;
}

export function personLine(p: Omit<Person, 'line'>): string {
  return [
    `person ${p.id}  ${q(p.name || p.id)}`,
    p.title?.trim() ? `title ${q(p.title)}` : '',
    p.role?.trim() ? `role ${q(p.role)}` : '',
    p.photo?.trim() ? `photo ${q(p.photo)}` : '',
    p.update ? 'update' : '',
  ].filter(Boolean).join('  ');
}

export function noteLine(n: Omit<Note, 'line'>): string {
  return [
    `note ${n.kind}`,
    `on ${fullDate(n.on)}`,
    n.by ? `by ${n.by}` : '',
    n.about ? `about ${n.about}${n.aboutName ? ` as ${q(n.aboutName)}` : ''}` : '',
    !n.about && n.goal ? `goal ${n.goal}${n.aboutName ? ` as ${q(n.aboutName)}` : ''}` : '',
    !n.about && !n.goal && n.topic?.trim() ? `topic ${q(n.topic)}` : '',
    q(n.text),
    n.need?.trim() ? `need ${q(n.need)}` : '',
    n.doing?.trim() ? `doing ${q(n.doing)}` : '',
    n.resolved ? 'resolved' : '',
    n.context?.trim() ? `context ${q(n.context)}` : '',
    ...(n.sources ?? []).filter((x) => x.url.trim()).map((x) => `source ${q(x.url)}${x.label?.trim() ? ` ${q(x.label)}` : ''}`),
  ].filter(Boolean).join('  ');
}

export function sentLine(s: Omit<SentUpdate, 'line'>): string {
  return [
    `sent  on ${fullDate(s.on)}`,
    s.week !== undefined ? `week ${fullDate(s.week)}` : '',
    s.headline?.trim() ? q(s.headline) : '',
    ...Object.entries(s.statuses).map(([id, st]) => `status ${id} ${st}`),
  ].filter(Boolean).join('  ');
}

/** A new person id from a name ("Maya Rossi" → "maya"), unique in the team. */
export function newPersonId(team: Team, name: string): string {
  const first = slugify(name.trim().split(/\s+/)[0] ?? '') || 'person';
  const base = first === 'item' ? 'person' : first;
  const used = new Set(team.people.map((p) => p.id));
  if (!used.has(base)) return base;
  const full = slugify(name);
  if (full !== 'item' && !used.has(full)) return full;
  for (let n = 2; ; n++) if (!used.has(`${base}-${n}`)) return `${base}-${n}`;
}

/**
 * Writes the team: every `person` and `role` line, in place of the old ones (where the first of them was), or after
 * the header lines when there were none. `roles` null keeps the plan's roles as they are; the defaults are never written.
 */
export function writeTeam(doc: Doc, people: Array<Omit<Person, 'line'>>, roles: string[] | null = null): string {
  const team = readTeam(doc);
  const keepRoles = roles === null ? (team.ownRoles ? team.roles : []) : roles;
  const sameAsDefault = keepRoles.length === DEFAULT_ROLES.length && keepRoles.every((r, i) => r === DEFAULT_ROLES[i]);
  const block = [
    ...people.map(personLine),
    ...(sameAsDefault ? [] : keepRoles.filter((r) => r.trim()).map((r) => `role ${q(r)}`)),
  ];
  const old = doc.lines.map((l, i) => (worklogLine(l) === 'person' || worklogLine(l) === 'role' ? i : -1)).filter((i) => i >= 0);
  const lines = doc.lines.slice();
  if (old.length) {
    const at = old[0]!;
    for (const i of [...old].reverse()) lines.splice(i, 1);
    lines.splice(at, 0, ...block);
    return lines.join('\n');
  }
  if (!block.length) return doc.text;
  // Before the first goal (or the first line that isn't a header), with a blank line around it.
  let at = lines.findIndex((l) => /^\s*#/.test(l));
  if (at < 0) at = lines.length;
  while (at > 0 && !lines[at - 1]!.trim()) at--;
  lines.splice(at, 0, '', ...block);
  return lines.join('\n');
}

/**
 * Sets who leads an initiative, or a whole goal with `goal:<id>` (a `lead "id"` line under its heading), or takes it
 * off with null.
 */
export function setLead(doc: Doc, id: string, personId: string | null): string {
  const goal = id.startsWith('goal:') ? doc.visions.find((v) => v.id === id.slice(5)) : undefined;
  const target = goal ?? doc.initiatives.find((i) => i.id === id);
  if (!target || target.line < 0 || !(goal ? /^\s*#\s/ : /^\s*##\s/).test(doc.lines[target.line] ?? '')) return doc.text;
  const lines = doc.lines.slice();
  // Its own lines: up to the next heading (a goal's lead sits above its first initiative).
  let end = target.line + 1;
  while (end < lines.length && !/^\s*#{1,2}\s/.test(lines[end]!) && !worklogLine(lines[end]!) && !/^\s*moved\s/.test(lines[end]!)) end++;
  for (let i = end - 1; i > target.line; i--) if (leadLine(lines[i]!) !== null) lines.splice(i, 1);
  if (personId) {
    let at = target.line + 1;
    while (lines[at]?.trim().startsWith('>')) at++;
    lines.splice(at, 0, `lead ${q(personId)}`);
  }
  return lines.join('\n');
}

/** Appends lines to the log at the end of the file, under its header. */
export function appendToLog(text: string, line: string): string {
  const trimmed = text.replace(/\s+$/, '');
  return trimmed.includes(LOG_HEADER) ? `${trimmed}\n${line}\n` : `${trimmed}\n\n${LOG_HEADER}\n${line}\n`;
}

export function addNote(doc: Doc, n: Omit<Note, 'line'>): string {
  return appendToLog(doc.text, noteLine(n));
}

export function setNote(doc: Doc, line: number, n: Omit<Note, 'line'>): string {
  return replaceLines(doc.text, new Map([[line, noteLine(n)]]));
}

export function removeNote(doc: Doc, line: number): string {
  return replaceLines(doc.text, new Map([[line, null]]));
}

/** Records a sent update: the day, the headline and each initiative's status, so the next update can say what changed. */
export function addSent(doc: Doc, s: Omit<SentUpdate, 'line'>): string {
  return appendToLog(doc.text, sentLine(s));
}

/** The week (its Monday) a sent report was for: the one it names, else the week before it was sent. */
export function sentWeekOf(s: Pick<SentUpdate, 'on' | 'week'>): Day {
  if (s.week !== undefined) return s.week;
  const monday = s.on - ((ymd(s.on).weekday + 6) % 7);
  return monday - 7;
}

/** The report sent for a week, if it was. */
export function sentFor(doc: Doc, week: Day): SentUpdate | undefined {
  return readSent(doc).filter((s) => sentWeekOf(s) === week).sort((a, b) => b.on - a.on)[0];
}

/** "MR" for Maya Rossi. */
export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return (parts[0]![0]! + (parts.length > 1 ? parts[parts.length - 1]![0]! : '')).toUpperCase();
}
