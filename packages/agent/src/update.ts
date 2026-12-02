import { tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import {
  type UpdateDraft, type WeekEntry, STATUSES, STATUS_NAMES, docToday, formatLong, itemLine, parse, readTeam, weekLabel,
} from '@gantt/core';
import { type Runner, claudeCode, describeError } from './index';

/**
 * Claude helping with the weekly update: it reads the week's log and the draft, and proposes a new draft (tighter
 * wording, a summary, a different grouping…). The person sees it and applies it or not; nothing is sent anywhere.
 */

export interface UpdateAgentInput {
  claudePath: string;
  /** The plan file. */
  text: string;
  draft: UpdateDraft;
  entries: WeekEntry[];
  instruction: string;
  onProgress?: (message: string) => void;
  signal?: AbortSignal;
  /** For tests: stands in for Claude Code. */
  run?: Runner;
}

export interface UpdateAgentOutput {
  ok: boolean;
  summary: string;
  draft?: UpdateDraft;
  error?: string;
}

const SYSTEM = `You help a project lead write their weekly update for senior management (or the team, or partners) from what was logged that week.

You get the week's log entries (each with a key), the plan's initiatives and the current draft of the update. The draft has a headline, a short summary, sections (each with a title, the initiative it is about if any, and items), decisions and help needed (asks), and a status for each initiative: on-track, watch, at-risk or done.

Each item refers to a log entry by its key; for a date move or a milestone the app shows the dates itself, so an item's text is only the explanation (why it moved). Items whose key starts with "own:" were written by hand. Keep keys as they are; to add a line of your own, use a new key starting with "own:".

How to work:
- Do what the person asked and nothing else. Keep their wording where you weren't asked to change it.
- Write for busy senior readers: plain, short, concrete. Lead with outcomes and decisions. No jargon, no hype, no emoji, no markdown.
- Only state facts that are in the log entries or the draft. Never invent numbers, dates or names.
- When asked to write a headline, make it one line that says the week's most important news. A summary is two or three sentences.
- Call set_update exactly once with the whole new draft, then reply in one short sentence saying what you changed.`;

const item = z.object({ key: z.string(), text: z.string() });
const draftSchema = {
  headline: z.string(),
  summary: z.string(),
  sections: z.array(z.object({ id: z.string(), title: z.string(), initiativeId: z.string().optional(), items: z.array(item) })),
  asks: z.array(item),
  statuses: z.record(z.string(), z.enum(STATUSES as [string, ...string[]])),
};

function context(input: UpdateAgentInput): string {
  const doc = parse(input.text);
  const team = readTeam(doc);
  const who = (id?: string) => (id ? team.people.find((p) => p.id === id)?.name ?? id : undefined);
  const entries = input.entries.map((e) => {
    const about = e.initiativeName ? `about ${e.initiativeName}` : e.topic ? `not on the roadmap (${e.topic})` : '';
    const extra = [e.need ? `needs: ${e.need}` : '', e.resolved ? 'resolved' : '', who(e.by) ? `logged by ${who(e.by)}` : ''].filter(Boolean).join('; ');
    return `- [${e.key}] ${e.kind}, ${formatLong(e.on)}, ${about}: ${itemLine({ key: e.key, text: e.text }, e)}${extra ? ` (${extra})` : ''}`;
  });
  return [
    `Plan: ${doc.title ?? 'Plan'}. Today is ${formatLong(docToday(doc))}. The update is for the week of ${weekLabel(input.draft.week)}.`,
    `Initiatives: ${doc.initiatives.filter((i) => i.line >= 0).map((i) => `${i.id} = "${i.title}"`).join('; ')}.`,
    `Statuses: ${STATUSES.map((s) => `${s} (${STATUS_NAMES[s]})`).join(', ')}.`,
    `This week's log:\n${entries.join('\n') || '(nothing logged)'}`,
    `The current draft (JSON):\n${JSON.stringify({ headline: input.draft.headline, summary: input.draft.summary, sections: input.draft.sections, asks: input.draft.asks, statuses: input.draft.statuses }, null, 1)}`,
  ].join('\n\n');
}

export async function runUpdateAgent(input: UpdateAgentInput): Promise<UpdateAgentOutput> {
  const progress = (m: string) => input.onProgress?.(m);
  let proposed: UpdateDraft | undefined;
  const tools = [
    tool('set_update', 'Replaces the draft of the update with this one. Pass the whole draft.', draftSchema, async (d) => {
      proposed = { ...input.draft, ...d, statuses: d.statuses as UpdateDraft['statuses'], grouping: 'custom' };
      // The same grouping as before, when the sections are the same.
      if (JSON.stringify(d.sections.map((s) => s.id)) === JSON.stringify(input.draft.sections.map((s) => s.id))) proposed.grouping = input.draft.grouping;
      progress('Draft ready');
      return { content: [{ type: 'text' as const, text: 'Saved. Now reply in one short sentence.' }] };
    }),
  ];
  const abort = new AbortController();
  const onAbort = () => abort.abort();
  input.signal?.addEventListener('abort', onAbort);
  progress('Reading the week…');
  let reply = '';
  try {
    const run = (input.run ?? claudeCode)({
      prompt: `${context(input)}\n\nRequest: ${input.instruction}`,
      system: SYSTEM, tools: tools as never, claudePath: input.claudePath, abort, readApps: false, onRead: () => {},
    });
    for await (const m of run) {
      if (m.type === 'assistant') {
        const said = m.message.content.filter((b) => b.type === 'text').map((b) => (b as { text: string }).text).join(' ').trim();
        if (said) reply = said;
      } else if (m.type === 'result' && m.subtype === 'success' && !m.is_error) reply = m.result.trim() || reply;
    }
  } catch (err) {
    if (abort.signal.aborted) return { ok: false, summary: '', error: 'Cancelled.' };
    return { ok: false, summary: '', error: describeError(err) };
  } finally {
    input.signal?.removeEventListener('abort', onAbort);
  }
  if (abort.signal.aborted) return { ok: false, summary: '', error: 'Cancelled.' };
  if (!proposed) return { ok: false, summary: reply, error: reply || 'Claude didn’t suggest a change.' };
  return { ok: true, summary: reply || 'Here’s a new draft.', draft: proposed };
}
