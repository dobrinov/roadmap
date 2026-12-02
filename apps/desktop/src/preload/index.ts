import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';

// A deliberately small bridge: named channels only, no raw ipcRenderer.
const INVOKE = new Set([
  'file:open', 'file:read', 'file:readLinked', 'file:pickPlans', 'file:createSpace', 'file:create', 'file:save', 'file:recent', 'file:restore',
  'history:list', 'history:baseline', 'asset:resolve', 'asset:pickLogo', 'asset:pickPhoto', 'agent:run', 'agent:update',
  'export:save', 'export:viewer', 'settings:get', 'settings:set', 'claude:check', 'claude:signIn', 'app:info', 'update:state',
]);
const SEND = new Set(['file:watch', 'agent:cancel', 'window:fullscreen', 'app:seen', 'update:check', 'update:install']);
const LISTEN = new Set(['file:changed', 'command', 'agent:progress', 'update:state']);

contextBridge.exposeInMainWorld('desktop', {
  platform: process.platform,
  invoke: (channel: string, ...args: unknown[]) => {
    if (!INVOKE.has(channel)) throw new Error(`Unknown channel ${channel}`);
    return ipcRenderer.invoke(channel, ...args);
  },
  send: (channel: string, ...args: unknown[]) => {
    if (SEND.has(channel)) ipcRenderer.send(channel, ...args);
  },
  on: (channel: string, cb: (payload: unknown) => void) => {
    if (!LISTEN.has(channel)) return () => {};
    const fn = (_e: IpcRendererEvent, payload: unknown) => cb(payload);
    ipcRenderer.on(channel, fn);
    return () => ipcRenderer.removeListener(channel, fn);
  },
});
