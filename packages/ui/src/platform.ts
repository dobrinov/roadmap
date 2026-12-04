import type { SavedView } from './viewMemory';
import type { Brand, UpdateDraft, WeekEntry } from '@gantt/core';

/**
 * Everything the UI needs from its host. The desktop app implements this
 * over Electron IPC; a hosted web version implements it over an API.
 */
export interface PlanFile {
  /** Opaque location (a file path on desktop, a document id on the web). */
  path: string;
  name: string;
  text: string;
}

export interface Revision {
  id: string;
  at: number;
  author: 'you' | 'claude';
  /** Where the change came from: "comment", "replan", "editor", "file" (edited outside the app)… */
  source: string;
  message: string;
  text: string;
  baseline?: string;
  /** Who made the change, when several people share the plans (the hosted version); absent for your own. */
  by?: string;
}

export interface SaveMeta {
  author: Revision['author'];
  source: string;
  message: string;
}

export interface AgentFocus {
  itemId?: string;
  initiativeId?: string;
  issueId?: string;
}

export interface AgentRequest {
  path: string;
  text: string;
  instruction: string;
  focus?: AgentFocus;
  /** "edit": change the plan. "options": propose up to three alternative plans. */
  mode: 'edit' | 'options';
  /** Who is asking: their person id in the plan's team (for `by` on what Claude logs). */
  me?: string;
}

/** Asks Claude to rework the weekly update: the plan, the week's log, the draft, and what to do. */
export interface UpdateAgentRequest {
  text: string;
  draft: UpdateDraft;
  entries: WeekEntry[];
  instruction: string;
}

export interface UpdateAgentResult {
  ok: boolean;
  summary: string;
  draft?: UpdateDraft;
  error?: string;
}

export interface AgentOption {
  title: string;
  outcome: string;
  summary: string;
  text: string;
  recommended?: boolean;
}

export interface AgentResult {
  ok: boolean;
  summary: string;
  /** The new file text (mode "edit"), when anything changed. */
  text?: string;
  options?: AgentOption[];
  error?: string;
}

/** Whether Claude can work for the app: through Claude Code on this computer, signed in to the person's Claude account. */
export type ClaudeConnection =
  | { state: 'ready'; email?: string }
  | { state: 'signed-out' }
  | { state: 'missing' }
  /** No way to connect here (the web version, for now). */
  | { state: 'unavailable' };

export interface Settings {
  theme: 'system' | 'light' | 'dark';
  claude: ClaudeConnection;
  /** Branding applied to plans that don't set their own. */
  brand: Brand;
  /** Logo shown when a plan doesn't set one (data URL). */
  logo?: string | null;
  /** What happens to a change Claude suggests: shown on the chart to apply or discard (default), or applied straight away. */
  claudeApply?: 'preview' | 'auto';
  /** Let Claude read your connected apps (Jira, Confluence, Slack, meetings) to update the plan. Read only; off by default. */
  claudeReadApps?: boolean;
  /** Your name, as on the plans' Team pages: what you log is logged as you. */
  yourName?: string;
  /** Plans open read only (the default) or ready to edit: whichever was last chosen with "Read only". */
  readOnly?: boolean;
}

export interface AppInfo {
  version: string;
  /** The version the person last saw "What's new" for; null on a first run. */
  previousVersion: string | null;
  /** CHANGELOG.md, shipped with the app. */
  changelog: string;
}

/** Where an automatic update is. Hosts without updates (the hosted web app) stay "unsupported". */
export type UpdateState =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'none'; manual: boolean }
  | { kind: 'downloading'; version: string; percent: number }
  | { kind: 'ready'; version: string; notes: string | null }
  /** A newer version to download and install by hand (a Mac app that isn't signed can't update itself). */
  | { kind: 'available'; version: string; notes: string | null; url: string }
  | { kind: 'error'; message: string; manual: boolean }
  | { kind: 'unsupported' };

export type ExportKind = 'svg' | 'png' | 'html' | 'js' | 'plan';

export interface Platform {
  kind: 'desktop' | 'web';
  openFile(): Promise<PlanFile | null>;
  readFile(path: string): Promise<PlanFile>;
  /** Reads a file for a preview (the welcome screen's cards) without opening it: recent files and history stay as they are. */
  peekFile(path: string): Promise<string>;
  /** Asks where to save a new plan and writes it. */
  createFile(suggestedName: string, text: string): Promise<PlanFile | null>;
  saveFile(path: string, text: string, meta: SaveMeta): Promise<void>;
  recent(): Promise<Array<{ path: string; name: string }>>;
  /** The plan to reopen on launch (the one a link names, else the last one that was open), if any. */
  restore(): Promise<PlanFile | null>;
  /** Tells the host which plan is open (null: the start page), so a hosted version can keep it in the address bar. */
  showing?(path: string | null): void;
  /** A link that opens this plan, where plans have links (the hosted version); with a view, it opens on that page, looked at that way. */
  planLink?(path: string, view?: SavedView): string | null;
  /** The view the link this page was opened from asks for, read once (then it's the person's own choice again). */
  linkedView?(): SavedView | null;
  /** Called when the open file changes on disk (another editor, git pull, Claude Code…). */
  onExternalChange(cb: (file: PlanFile) => void): () => void;
  /** Called when the OS or menu asks to open a file / start a new one. */
  onCommand(cb: (cmd: { kind: 'open'; file: PlanFile } | { kind: 'new' } | { kind: 'new-space' } | { kind: 'present' } | { kind: 'export' } | { kind: 'whats-new' } | { kind: 'undo' } | { kind: 'redo' }) => void): () => void;
  /** Watches these files for outside changes (a company view watches every team plan). */
  watch(paths: string | string[] | null): void;

  /** Reads a file referenced from another one (a team plan listed in a .planspace file). */
  readLinked(fromPath: string, ref: string): Promise<PlanFile>;
  /** Asks which plans make up a new company view, and where to save its .planspace file. */
  createSpace(): Promise<PlanFile | null>;
  /** Lets the user pick team plans to add to a company view; returns paths relative to it. */
  pickPlans(spacePath: string): Promise<Array<{ path: string; name: string; title?: string }>>;

  history(path: string): Promise<Revision[]>;
  setBaseline(path: string, revisionId: string, name: string | null): Promise<void>;

  /** Turns a logo reference in a plan (relative path or URL) into something an <img> can show. */
  resolveAsset(path: string, ref: string): Promise<string | null>;
  /** Lets the user pick a logo image; returns the reference to write into the plan. */
  pickLogo(path: string): Promise<string | null>;

  askClaude(req: AgentRequest, onProgress: (message: string) => void): Promise<AgentResult>;
  /** Claude reworking the weekly update. Hosts where Claude can't run leave it out. */
  askClaudeUpdate?(req: UpdateAgentRequest, onProgress: (message: string) => void): Promise<UpdateAgentResult>;
  /** Lets the user pick a person's photo; returns the reference to write into the plan. */
  pickPhoto?(path: string, personId: string): Promise<string | null>;
  cancelClaude(): void;

  saveExport(defaultName: string, kind: ExportKind, data: string | Uint8Array): Promise<boolean>;
  /** The standalone viewer bundle used for HTML and embed exports. */
  viewerScript(): Promise<string>;

  getSettings(): Promise<Settings>;
  setSettings(patch: Partial<Omit<Settings, 'claude'>>): Promise<Settings>;
  /** Looks again for Claude Code and whether it is signed in. */
  checkClaude(): Promise<Settings>;
  /** Opens a terminal running `claude auth login`. */
  signInClaude(): Promise<void>;
  setFullscreen(on: boolean): void;

  appInfo(): Promise<AppInfo>;
  /** Remembers that "What's new" for this version has been shown. */
  markSeen(version: string): void;
  updateState(): Promise<UpdateState>;
  onUpdate(cb: (state: UpdateState) => void): () => void;
  checkForUpdates(): void;
  /** Restarts the app into the downloaded update, or opens the download of one to install by hand. */
  installUpdate(): void;
}
