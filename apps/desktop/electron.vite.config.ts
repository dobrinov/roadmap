import { resolve } from 'node:path';
import { defineConfig, externalizeDepsPlugin } from 'electron-vite';
import react from '@vitejs/plugin-react';
import { viewerPlugin } from '../viewer/bundle';

export default defineConfig({
  main: {
    // Workspace packages and the Claude Agent SDK are bundled in; only electron-updater stays external.
    plugins: [externalizeDepsPlugin({ exclude: ['@gantt/core', '@gantt/agent', '@anthropic-ai/claude-agent-sdk', 'zod'] })],
    build: { rollupOptions: { input: resolve(__dirname, 'src/main/index.ts') } },
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: { rollupOptions: { input: resolve(__dirname, 'src/preload/index.ts') } },
  },
  renderer: {
    root: resolve(__dirname, 'src/renderer'),
    // viewerPlugin: the viewer for HTML and embed exports, built from the current source (served in dev, written to out/renderer).
    plugins: [react(), viewerPlugin()],
    build: { rollupOptions: { input: resolve(__dirname, 'src/renderer/index.html') } },
  },
});
