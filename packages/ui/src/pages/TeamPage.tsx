import { useMemo, useState } from 'react';
import { type Doc, type Person, newPersonId, parse, readNotes, readTeam, setLead, writeTeam } from '@gantt/core';
import type { Platform, Settings } from '../platform';
import { Icon } from '../icons';
import { Avatar, meIn, usePhotos } from './people';

type Draft = Omit<Person, 'line'>;

/** Role colours, by position in the plan's list (fixed, so a role keeps its colour). */
const TINTS = ['violet', 'slate', 'blue', 'plain', 'amber', 'teal', 'pink', 'green'];

/**
 * The team: who is on the project, their job titles, their role on it (the plan's own list of roles), what they
 * lead, who gets the weekly update, and photos. The log, the update and the team slide use it.
 */
export function TeamPage({ doc, path, platform, settings, onSettings, commit, onPresent }: {
  doc: Doc; path: string; platform: Platform; settings: Settings | null;
  onSettings: (s: Settings) => void;
  commit: (text: string, message: string) => void;
  onPresent: () => void;
}) {
  const team = useMemo(() => readTeam(doc), [doc]);
  const photos = usePhotos(platform, path, team.people);
  const me = meIn(team, settings?.yourName);
  const [filter, setFilter] = useState<string | null>(null);
  const [openRole, setOpenRole] = useState<string | null>(null);
  const [openPhoto, setOpenPhoto] = useState<string | null>(null);
  const [roleDraft, setRoleDraft] = useState('');
  const [newRole, setNewRole] = useState<string | null>(null);
  const [url, setUrl] = useState('');

  const people: Draft[] = team.people.map(({ line: _l, ...p }) => p);
  const save = (next: Draft[], message: string, roles: string[] | null = null) => commit(writeTeam(doc, next, roles), message);
  const update = (id: string, patch: Partial<Draft>, message: string) => save(people.map((p) => (p.id === id ? { ...p, ...patch } : p)), message);
  /** What a person leads: whole goals (as `goal:<id>`) and initiatives. */
  const leads = (id: string) => [
    ...doc.visions.filter((v) => v.lead === id).map((v) => ({ id: `goal:${v.id}`, title: v.title })),
    ...doc.initiatives.filter((i) => i.lead === id).map((i) => ({ id: i.id, title: i.title })),
  ];

  const addRole = (name: string, assignTo?: string) => {
    const n = name.trim();
    if (!n) return;
    const roles = team.roles.some((r) => r.toLowerCase() === n.toLowerCase()) ? team.roles : [...team.roles, n];
    const next = assignTo ? people.map((p) => (p.id === assignTo ? { ...p, role: n } : p)) : people;
    commit(writeTeam(doc, next, roles), assignTo ? `Made ${people.find((p) => p.id === assignTo)?.name} ${n}` : `Added the role ${n}`);
    setRoleDraft(''); setNewRole(null); setOpenRole(null);
  };
  const removeRole = (r: string) => {
    commit(writeTeam(doc, people, team.roles.filter((x) => x !== r)), `Removed the role ${r}`);
    if (filter === r) setFilter(null);
  };
  const addPerson = () => {
    const id = newPersonId(team, 'New person');
    save([...people, { id, name: 'New person', role: team.roles.includes('Contributor') ? 'Contributor' : team.roles[team.roles.length - 1] }], 'Added a person to the team');
    setFilter(null);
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
    save(people.map((x) => (x.id === p.id ? { ...x, id, name } : x)), name ? `Renamed ${p.name || 'a person'} to ${name}` : 'Cleared a name');
  };
  const iAm = async (p: Draft) => onSettings(await platform.setSettings({ yourName: p.name }));

  const shown = people.filter((p) => !filter || p.role === filter);
  const tint = (role?: string) => TINTS[Math.max(0, team.roles.indexOf(role ?? '')) % TINTS.length];

  return (
    <div className="page team-page">
      <div className="team-head">
        <div className="grow">
          <h1>Team <span className="muted">· {people.length} {people.length === 1 ? 'person' : 'people'}</span></h1>
          <p className="muted">The log, the weekly update and the team slide use this list. Change a name, photo or role here and it changes everywhere.</p>
        </div>
        <button onClick={onPresent} disabled={!people.length}><Icon name="present" size={14} /> Present the team</button>
        <button className="primary" onClick={addPerson}><Icon name="plus" size={14} /> Add person</button>
      </div>

      <div className="role-chips" role="group" aria-label="Roles">
        <span className="muted">Roles</span>
        <button className="pill" aria-pressed={!filter} onClick={() => setFilter(null)}>Everyone <span className="pill-n">{people.length}</span></button>
        {team.roles.map((r) => {
          const n = people.filter((p) => p.role === r).length;
          return (
            <span key={r} className={`role-chip tint-${tint(r)}${filter === r ? ' on' : ''}`}>
              <button aria-pressed={filter === r} onClick={() => setFilter(filter === r ? null : r)}>{r} <span className="pill-n">{n}</span></button>
              {n === 0 && <button className="role-x" aria-label={`Remove the ${r} role`} onClick={() => removeRole(r)}><Icon name="close" size={10} /></button>}
            </span>
          );
        })}
        {newRole === null
          ? <button className="pill dashed" onClick={() => setNewRole('')}><Icon name="plus" size={11} /> New role</button>
          : (
            <span className="row gap">
              <input autoFocus aria-label="New role" value={newRole} placeholder="e.g. Compliance reviewer" onChange={(e) => setNewRole(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') addRole(newRole); if (e.key === 'Escape') setNewRole(null); }} />
              <button className="small primary" disabled={!newRole.trim()} onClick={() => addRole(newRole)}>Add</button>
              <button className="small" onClick={() => setNewRole(null)}>Cancel</button>
            </span>
          )}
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
                <th scope="col">Name</th>
                <th scope="col">Job title</th>
                <th scope="col">Role on this project</th>
                <th scope="col">Leads</th>
                <th scope="col">Gets the weekly update</th>
                <th scope="col"><span className="sr-only">Remove</span></th>
              </tr>
            </thead>
            <tbody>
              {shown.map((p) => (
                <tr key={p.id}>
                  <td>
                    <div className="row gap nowrap">
                      <button className="avatar-btn" aria-label={`Change photo for ${p.name || 'this person'}`} aria-expanded={openPhoto === p.id}
                        onClick={() => { setOpenPhoto(openPhoto === p.id ? null : p.id); setOpenRole(null); setUrl(''); }}>
                        <Avatar person={{ ...p, line: 0 }} photo={photos[p.id]} size={36} />
                        <span className="avatar-edit" aria-hidden="true"><Icon name="pencil" size={9} /></span>
                      </button>
                      <input id={`person-name-${p.id}`} className="ed ed-name" aria-label="Name" placeholder="Name" defaultValue={p.name} key={`n-${p.name}`}
                        onBlur={(e) => { const v = e.target.value.trim(); if (v !== p.name) rename(p, v); }}
                        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
                      {me?.id === p.id
                        ? <span className="chip subtle">you</span>
                        : p.name && <button className="link small this-is-me" onClick={() => void iAm(p)}>This is me</button>}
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
                    <input className="ed" aria-label="Job title" placeholder="e.g. Engineering lead" defaultValue={p.title ?? ''} key={`t-${p.title}`}
                      onBlur={(e) => { const v = e.target.value.trim(); if (v !== (p.title ?? '')) update(p.id, { title: v || undefined }, `Changed ${p.name}’s job title`); }}
                      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
                  </td>
                  <td>
                    <button className={`role-btn tint-${tint(p.role)}`} aria-expanded={openRole === p.id} aria-label={`Role: ${p.role ?? 'none'}. Change`}
                      onClick={() => { setOpenRole(openRole === p.id ? null : p.id); setOpenPhoto(null); setRoleDraft(''); }}>
                      {p.role || 'No role'} <Icon name="chevron" size={10} />
                    </button>
                    {openRole === p.id && (
                      <div className="pop-panel role-menu">
                        {team.roles.map((r) => (
                          <button key={r} className="menu-row" onClick={() => { update(p.id, { role: r }, `Made ${p.name || 'them'} ${r}`); setOpenRole(null); }}>
                            <span className={`role-dot tint-${tint(r)}`} />{r}<span className="grow" />{p.role === r && <Icon name="check" size={12} />}
                          </button>
                        ))}
                        <div className="row gap nowrap role-new">
                          <input aria-label="New role" className="grow" placeholder="New role…" value={roleDraft} onChange={(e) => setRoleDraft(e.target.value)}
                            onKeyDown={(e) => { if (e.key === 'Enter') addRole(roleDraft, p.id); }} />
                          <button className="small primary" disabled={!roleDraft.trim()} onClick={() => addRole(roleDraft, p.id)}>Add</button>
                        </div>
                      </div>
                    )}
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
                    <label className="row gap nowrap">
                      <input type="checkbox" checked={!!p.update} onChange={(e) => update(p.id, { update: e.target.checked || undefined }, e.target.checked ? `${p.name} gets the weekly update` : `${p.name} no longer gets the weekly update`)} />
                      {p.update ? 'Yes' : 'No'}
                    </label>
                  </td>
                  <td>
                    <button className="icon-btn small" aria-label={`Remove ${p.name || 'this person'} from the team`}
                      onClick={() => save(people.filter((x) => x.id !== p.id), `Removed ${p.name || 'a person'} from the team`)}>
                      <Icon name="trash" size={13} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="team-notes">
        <div>
          <h2>Roles are yours to define</h2>
          <p className="muted">Sponsor, Owner, Lead, Contributor and Stakeholder are there to start with. Add your own with <b>New role</b> or from anyone’s role menu, and remove one nobody has. Job titles are free text.</p>
        </div>
        <div>
          <h2>Who you are</h2>
          <p className="muted">{me ? <>You’re <b>{me.name}</b>: what you log is logged as you.</> : <>Press <b>This is me</b> next to your name, so what you log is logged as you.</>}</p>
        </div>
      </div>
    </div>
  );
}
