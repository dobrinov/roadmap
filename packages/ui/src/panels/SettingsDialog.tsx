import { useState } from 'react';
import { type Doc, upsertDirective } from '@gantt/core';
import type { Platform, Settings } from '../platform';
import { Icon } from '../icons';

const FONTS = ['', 'Inter', 'IBM Plex Sans', 'Roboto', 'Source Sans 3', 'Georgia', 'Helvetica Neue'];

export function SettingsDialog({ platform, settings, onSettings, doc, text, path, onPlanChange, onClose }: {
  platform: Platform; settings: Settings; onSettings: (s: Settings) => void;
  doc: Doc; text: string; path: string; onPlanChange: (text: string, message: string) => void; onClose: () => void;
}) {
  const [tab, setTab] = useState<'plan' | 'app'>('plan');
  const [key, setKey] = useState('');
  const [keyStatus, setKeyStatus] = useState('');

  const setBrand = (k: string, v: string | null, msg: string) => onPlanChange(upsertDirective(text, ['brand', k], v || null), msg);

  return (
    <div className="modal-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-label="Settings">
        <div className="modal-head">
          <div className="segmented" role="tablist">
            <button role="tab" aria-selected={tab === 'plan'} aria-pressed={tab === 'plan'} onClick={() => setTab('plan')}>This plan</button>
            <button role="tab" aria-selected={tab === 'app'} aria-pressed={tab === 'app'} onClick={() => setTab('app')}>App</button>
          </div>
          <button className="icon-btn small" aria-label="Close" onClick={onClose}><Icon name="close" size={12} /></button>
        </div>

        {tab === 'plan' && (
          <div className="form">
            <p className="faint small">Branding is saved in the plan file, so it travels with it into exports and presentations.</p>
            <label className="field"><span>Name shown on exports</span>
              <input defaultValue={doc.brand.name ?? ''} placeholder={settings.brand.name ?? 'e.g. Acme Payments'}
                onBlur={(e) => e.target.value !== (doc.brand.name ?? '') && setBrand('name', e.target.value.trim(), 'Changed the brand name')} />
            </label>
            <div className="field"><span>Logo</span>
              <div className="row gap">
                <button onClick={async () => { const ref = await platform.pickLogo(path); if (ref) setBrand('logo', ref, 'Changed the logo'); }}>
                  <Icon name="image" size={14} /> {doc.brand.logo ? 'Change…' : 'Choose…'}
                </button>
                {doc.brand.logo && <button className="link" onClick={() => setBrand('logo', null, 'Removed the logo')}>Remove</button>}
                {doc.brand.logo && <span className="faint small">{doc.brand.logo}</span>}
              </div>
            </div>
            <label className="field"><span>Accent colour</span>
              <div className="row gap">
                <input type="color" value={doc.brand.accent ?? settings.brand.accent ?? '#18181B'}
                  onChange={(e) => setBrand('accent', e.target.value.toUpperCase(), 'Changed the accent colour')} />
                {doc.brand.accent && <button className="link" onClick={() => setBrand('accent', null, 'Reset the accent colour')}>Reset</button>}
              </div>
            </label>
            <label className="field"><span>Font</span>
              <select value={doc.brand.font ?? ''} onChange={(e) => setBrand('font', e.target.value, 'Changed the font')}>
                {FONTS.map((f) => <option key={f} value={f}>{f || 'Default'}</option>)}
              </select>
            </label>
            <label className="field"><span>Look</span>
              <select value={doc.brand.theme ?? ''} onChange={(e) => setBrand('theme', e.target.value, 'Changed the look')}>
                <option value="">Follow the app</option>
                <option value="light">Always light</option>
                <option value="dark">Always dark</option>
              </select>
            </label>
          </div>
        )}

        {tab === 'app' && (
          <div className="form">
            <label className="field"><span>Appearance</span>
              <select value={settings.theme} onChange={async (e) => onSettings(await platform.setSettings({ theme: e.target.value as Settings['theme'] }))}>
                <option value="system">Match the system</option>
                <option value="light">Light</option>
                <option value="dark">Dark</option>
              </select>
            </label>
            <div className="field"><span>Claude</span>
              {settings.hasApiKey ? (
                <div className="row gap">
                  <span className="small"><Icon name="check" size={12} /> Connected</span>
                  <button className="link" onClick={async () => onSettings(await platform.setApiKey(''))}>Disconnect</button>
                </div>
              ) : (
                <form className="row gap" onSubmit={async (e) => {
                  e.preventDefault();
                  setKeyStatus('Checking…');
                  const s = await platform.setApiKey(key.trim());
                  onSettings(s);
                  setKeyStatus(s.hasApiKey ? '' : 'That key did not work.');
                  setKey('');
                }}>
                  <input type="password" placeholder="Paste your Claude API key" value={key} onChange={(e) => setKey(e.target.value)} aria-label="Claude API key" />
                  <button className="primary" type="submit" disabled={!key.trim()}>Connect</button>
                </form>
              )}
              <span className="faint small">{keyStatus || 'Stored in your system keychain. Needed for comments and replanning.'}</span>
            </div>
            <p className="faint small">Defaults for plans that don't set their own branding:</p>
            <label className="field"><span>Company name</span>
              <input defaultValue={settings.brand.name ?? ''} onBlur={async (e) => onSettings(await platform.setSettings({ brand: { ...settings.brand, name: e.target.value.trim() || undefined } }))} />
            </label>
            <label className="field"><span>Accent colour</span>
              <input type="color" value={settings.brand.accent ?? '#18181B'} onChange={async (e) => onSettings(await platform.setSettings({ brand: { ...settings.brand, accent: e.target.value.toUpperCase() } }))} />
            </label>
            <div className="field"><span>Logo</span>
              <div className="row gap">
                {settings.logo && <img src={settings.logo} alt="" className="logo" />}
                <button onClick={async () => { const data = await platform.pickLogo(''); if (data) onSettings(await platform.setSettings({ logo: data })); }}>Choose…</button>
                {settings.logo && <button className="link" onClick={async () => onSettings(await platform.setSettings({ logo: null }))}>Remove</button>}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
