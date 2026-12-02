import type { AgentResult, AppInfo, UpdateAgentResult, PlanFile, Platform, Revision, Settings, UpdateState } from '@gantt/ui';
import changelog from '../../../../CHANGELOG.md?raw';

declare global {
  interface Window {
    desktop: {
      platform: string;
      invoke: <T = unknown>(channel: string, ...args: unknown[]) => Promise<T>;
      send: (channel: string, ...args: unknown[]) => void;
      on: (channel: string, cb: (payload: unknown) => void) => () => void;
    };
  }
}

const d = () => window.desktop;

export function createDesktopPlatform(): Platform {
  return {
    kind: 'desktop',
    openFile: () => d().invoke<PlanFile | null>('file:open'),
    readFile: (path) => d().invoke<PlanFile>('file:read', path),
    createFile: (name, text) => d().invoke<PlanFile | null>('file:create', name, text),
    saveFile: (path, text, meta) => d().invoke<void>('file:save', path, text, meta),
    recent: () => d().invoke('file:recent'),
    restore: () => d().invoke<PlanFile | null>('file:restore'),
    onExternalChange: (cb) => d().on('file:changed', (f) => cb(f as PlanFile)),
    onCommand: (cb) => d().on('command', (c) => cb(c as Parameters<typeof cb>[0])),
    watch: (paths) => d().send('file:watch', paths),
    readLinked: (from, ref) => d().invoke<PlanFile>('file:readLinked', from, ref),
    createSpace: () => d().invoke<PlanFile | null>('file:createSpace'),
    peekFile: (path) => d().invoke<string>('file:peek', path),
    pickPlans: (spacePath) => d().invoke('file:pickPlans', spacePath),
    history: (path) => d().invoke<Revision[]>('history:list', path),
    setBaseline: (path, id, name) => d().invoke<void>('history:baseline', path, id, name),
    resolveAsset: (path, ref) => d().invoke<string | null>('asset:resolve', path, ref),
    pickLogo: (path) => d().invoke<string | null>('asset:pickLogo', path),
    askClaude: async (req, onProgress) => {
      const off = d().on('agent:progress', (m) => onProgress(String(m)));
      try {
        return await d().invoke<AgentResult>('agent:run', req);
      } finally {
        off();
      }
    },
    askClaudeUpdate: async (req, onProgress) => {
      const off = d().on('agent:progress', (m) => onProgress(String(m)));
      try {
        return await d().invoke<UpdateAgentResult>('agent:update', req);
      } finally {
        off();
      }
    },
    pickPhoto: (path, personId) => d().invoke<string | null>('asset:pickPhoto', path, personId),
    cancelClaude: () => d().send('agent:cancel'),
    saveExport: (name, kind, data) => d().invoke<boolean>('export:save', name, kind, data),
    viewerScript: () => d().invoke<string>('export:viewer'),
    getSettings: () => d().invoke<Settings>('settings:get'),
    setSettings: (patch) => d().invoke<Settings>('settings:set', patch),
    checkClaude: () => d().invoke<Settings>('claude:check'),
    signInClaude: () => d().invoke<void>('claude:signIn'),
    setFullscreen: (on) => d().send('window:fullscreen', on),
    appInfo: async () => ({ ...(await d().invoke<Omit<AppInfo, 'changelog'>>('app:info')), changelog }),
    markSeen: (version) => d().send('app:seen', version),
    updateState: () => d().invoke<UpdateState>('update:state'),
    onUpdate: (cb) => d().on('update:state', (s) => cb(s as UpdateState)),
    checkForUpdates: () => d().send('update:check'),
    installUpdate: () => d().send('update:install'),
  };
}
