import { useEffect, useMemo, useRef, useState } from 'react';
import { type Doc, type Person, newPersonId, parse, readNotes, readTeam, setLead, writeTeam } from '@gantt/core';
import type { Platform } from '../platform';
import { Icon } from '../icons';
import { Avatar, usePhotos } from './people';

type Draft = Omit<Person, 'line'>;

/**
 * The team: who is on the project, their job titles, what they lead, and photos, in the order they are listed: the
 * team slide shows them in that order too. The log, the update and the team slide use it.
 */
export function TeamPage({ doc, path, platform, commit, onPresent }: {
  doc: Doc; path: string; platform: Platform;
  commit: (text: string, message: string) => void;
  onPresent: () => void;
}) {
  const team = useMemo(() => readTeam(doc), [doc]);
  const photos = usePhotos(platform, path, team.people);
  const [openPhoto, setOpenPhoto] = useState<string | null>(null);
  const [url, setUrl] = useState('');
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<number | null>(null);

  // Roles and "gets the update" are gone: saving the team writes neither, so older plans lose them on the next change.
  const people: Draft[] = team.people.map(({ line: _l, role: _r, update: _u, ...p }) => p);
  const save = (next: Draft[], message: string) => commit(writeTeam(doc, next, []), message);
  // A row keeps its key when a rename gives the person a new id, so the row (and where you are typing) isn't rebuilt.
  const rowKeys = useRef(new Map<string, string>());
  const rowKey = (id: string) => {
    const kept = rowKeys.current.get(id);
    if (kept) return kept;
    // A new person's placeholder id can match a key someone renamed earlier still holds.
    const taken = new Set([...rowKeys.current].filter(([other]) => other !== id && team.people.some((p) => p.id === other)).map(([, k]) => k));
    let key = id;
    for (let n = 2; taken.has(key); n++) key = `${id}~${n}`;
    return key;
  };
  /** Moves a person to a new place in the list (and so on the team slide). */
  const moveTo = (id: string, to: number) => {
    const from = people.findIndex((p) => p.id === id);
    if (from < 0 || to < 0 || to > people.length) return;
    const next = people.slice();
    const [p] = next.splice(from, 1);
    next.splice(to > from ? to - 1 : to, 0, p!);
    if (next.every((x, i) => x.id === people[i]!.id)) return;
    save(next, `Moved ${p!.name || 'a person'} ${to > from ? 'down' : 'up'} the list`);
  };
  const update = (id: string, patch: Partial<Draft>, message: string) => save(people.map((p) => (p.id === id ? { ...p, ...patch } : p)), message);
  /** What a person leads: whole goals (as `goal:<id>`) and initiatives. */
  const leads = (id: string) => [
    ...doc.visions.filter((v) => v.lead === id).map((v) => ({ id: `goal:${v.id}`, title: v.title })),
    ...doc.initiatives.filter((i) => i.lead === id).map((i) => ({ id: i.id, title: i.title })),
  ];

  const addPerson = () => {
    const id = newPersonId(team, 'New person');
    save([...people, { id, name: 'New person' }], 'Added a person to the team');
    setTimeout(() => { const el = document.getElementById(`person-name-${id}`) as HTMLInputElement | null; el?.focus(); el?.select(); }, 80);
  };
  /** Leads one goal or initiative (or none): the `lead` lines under the headings. */
  const setLeads = (id: string, target: string) => {
    let d = doc;
    for (const i of leads(id)) d = parse(setLead(d, i.id, null));
    if (target) d = parse(setLead(d, target, id));
    const name = target.startsWith('goal:') ? doc.visions.find((v) => v.id === target.slice(5))?.title : doc.initiatives.find((i) => i.id === target)?.title;
    const who = people.find((p) => p.id === id)?.name ?? id;
    commit(d.text, name ? `${who} leads ${name}` : `${who} no longer leads anything`);
  };
  const pickPhoto = async (id: string) => {
    const ref = platform.pickPhoto ? await platform.pickPhoto(path, id) : await platform.pickLogo(path);
    if (ref) { update(id, { photo: ref }, 'Changed a photo'); setOpenPhoto(null); }
  };
  /** A new person's placeholder id ("new") becomes one from their name, while nothing refers to it yet. */
  const rename = (p: Draft, name: string) => {
    const placeholder = /^new(-person)?(-\d+)?$/.test(p.id) && !readNotes(doc).some((n) => n.by === p.id) && !doc.initiatives.some((i) => i.lead === p.id) && !doc.visions.some((v) => v.lead === p.id);
    const id = placeholder && name ? newPersonId({ ...team, people: team.people.filter((x) => x.id !== p.id) }, name) : p.id;
    if (id !== p.id) rowKeys.current.set(id, rowKey(p.id));
    save(people.map((x) => (x.id === p.id ? { ...x, id, name } : x)), name ? `Renamed ${p.name || 'a person'} to ${name}` : 'Cleared a name');
  };

  return (
    <div className="page team-page">
      <div className="team-head">
        <div className="grow">
          <h1>Team <span className="muted">· {people.length} {people.length === 1 ? 'person' : 'people'}</span></h1>
          <p className="muted">The log, the weekly update and the team slide use this list. Drag people into the order you want: the team slide shows them in this order.</p>
        </div>
        <button onClick={onPresent} disabled={!people.length}><Icon name="present" size={14} /> Present the team</button>
        <button className="primary" onClick={addPerson}><Icon name="plus" size={14} /> Add person</button>
      </div>

      {people.length === 0 ? (
        <div className="team-empty">
          <p>Nobody here yet. Add the people on the project, so the log says who did what and the update goes to the right readers.</p>
          <button className="primary" onClick={addPerson}><Icon name="plus" size={14} /> Add person</button>
        </div>
      ) : (
        <div className="team-table-wrap">
          <table className="team-table">
            <thead>
              <tr>
                <th scope="col"><span className="sr-only">Order</span></th>
                <th scope="col">Name</th>
                <th scope="col">Job title</th>
                <th scope="col">Leads</th>
                <th scope="col"><span className="sr-only">Remove</span></th>
              </tr>
            </thead>
            <tbody>
              {people.map((p, k) => (
                <tr key={rowKey(p.id)} className={`${dragging === p.id ? 'dragging' : ''}${over === k && dragging && dragging !== p.id ? ' drop-above' : ''}${over === people.length && k === people.length - 1 && dragging ? ' drop-below' : ''}`}
                  onDragOver={(e) => { if (!dragging) return; e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); setOver(e.clientY > r.top + r.height / 2 ? k + 1 : k); }}
                  onDrop={(e) => { e.preventDefault(); if (dragging && over !== null) moveTo(dragging, over); setDragging(null); setOver(null); }}>
                  <td className="order-cell">
                    <button className="grip" draggable aria-label={`Move ${p.name || 'this person'}: drag, or use the arrow keys`}
                      onDragStart={(e) => { setDragging(p.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', p.id); const row = e.currentTarget.closest('tr'); if (row) e.dataTransfer.setDragImage(row, 20, 20); }}
                      onDragEnd={() => { setDragging(null); setOver(null); }}
                      onKeyDown={(e) => {
                        if (e.key === 'ArrowUp' && k > 0) { e.preventDefault(); moveTo(p.id, k - 1); }
                        if (e.key === 'ArrowDown' && k < people.length - 1) { e.preventDefault(); moveTo(p.id, k + 2); }
                      }}>
                      <Icon name="grip" size={14} strokeWidth={2.4} />
                    </button>
                  </td>
                  <td>
                    <div className="row gap nowrap">
                      <button className="avatar-btn" aria-label={`Change photo for ${p.name || 'this person'}`} aria-expanded={openPhoto === p.id}
                        onClick={() => { setOpenPhoto(openPhoto === p.id ? null : p.id); setUrl(''); }}>
                        <Avatar person={{ ...p, line: 0 }} photo={photos[p.id]} size={36} />
                        <span className="avatar-edit" aria-hidden="true"><Icon name="pencil" size={9} /></span>
                      </button>
                      <Field id={`person-name-${p.id}`} className="ed ed-name" label="Name" placeholder="Name" value={p.name} onSave={(v) => rename(p, v)} />
                    </div>
                    {openPhoto === p.id && (
                      <div className="pop-panel">
                        <b>Photo</b>
                        <button onClick={() => void pickPhoto(p.id)}><Icon name="image" size={14} /> Choose an image…</button>
                        <label className="small muted" htmlFor={`url-${p.id}`}>…or an image URL</label>
                        <div className="row gap nowrap">
                          <input id={`url-${p.id}`} className="grow" placeholder="https://…" value={url} onChange={(e) => setUrl(e.target.value)} />
                          <button className="small primary" disabled={!/^https?:\/\/\S+$/i.test(url.trim())} onClick={() => { update(p.id, { photo: url.trim() }, 'Changed a photo'); setOpenPhoto(null); }}>Use</button>
                        </div>
                        <div className="row gap">
                          {p.photo && <button className="link small" onClick={() => { update(p.id, { photo: undefined }, 'Removed a photo'); setOpenPhoto(null); }}>Use initials instead</button>}
                          <span className="grow" />
                          <button className="small" onClick={() => setOpenPhoto(null)}>Done</button>
                        </div>
                        <span className="small faint">A chosen image is copied into a “photos” folder next to the plan, so it travels with it. A URL is shown from where it is.</span>
                      </div>
                    )}
                  </td>
                  <td>
                    <Field className="ed" label="Job title" placeholder="e.g. Engineering lead" value={p.title ?? ''}
                      onSave={(v) => update(p.id, { title: v || undefined }, `Changed ${p.name}’s job title`)} />
                  </td>
                  <td>
                    <select aria-label="Goal or initiative they lead" value={leads(p.id)[0]?.id ?? ''} onChange={(e) => setLeads(p.id, e.target.value)}>
                      <option value="">—</option>
                      {doc.visions.filter((v) => v.line >= 0).map((v) => {
                        const now = (lead?: string) => (lead && lead !== p.id ? people.find((x) => x.id === lead)?.name : undefined);
                        return (
                          <optgroup key={v.id} label={v.title}>
                            <option value={`goal:${v.id}`}>{v.title}: the whole goal{now(v.lead) ? ` (now ${now(v.lead)})` : ''}</option>
                            {v.initiatives.filter((i) => i.line >= 0).map((i) => <option key={i.id} value={i.id}>{i.title}{now(i.lead) ? ` (now ${now(i.lead)})` : ''}</option>)}
                          </optgroup>
                        );
                      })}
                    </select>
                    {leads(p.id).length > 1 && <span className="small faint"> +{leads(p.id).length - 1} more</span>}
                  </td>
                  <td>
                    <button className="icon-btn small" aria-label={`Remove ${p.name || 'this person'} from the team`}
                      onClick={() => save(people.filter((x) => x.id !== p.id), `Removed ${p.name || 'a person'} from the team`)}>
                      <Icon name="trash" size={16} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/**
 * A text box that saves when you leave it (Enter leaves it, Escape puts the text back). It follows the plan when it
 * changes elsewhere, but never while you are typing in it, and is never rebuilt on a save.
 */
function Field({ value, onSave, label, ...rest }: { value: string; onSave: (v: string) => void; label: string; id?: string; className?: string; placeholder?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { const el = ref.current; if (el && document.activeElement !== el) el.value = value; }, [value]);
  return (
    <input ref={ref} aria-label={label} defaultValue={value} {...rest}
      onBlur={(e) => { const v = e.target.value.trim(); if (v !== value) onSave(v); }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') { e.currentTarget.value = value; e.currentTarget.blur(); }
      }} />
  );
}
