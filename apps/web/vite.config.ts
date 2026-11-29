import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viewerPlugin } from '../viewer/bundle';

export default defineConfig({
  // viewerPlugin: /viewer.js (for HTML and embed exports) is always built from the current source.
  plugins: [react(), viewerPlugin()],
  server: { port: 5173 },
});
