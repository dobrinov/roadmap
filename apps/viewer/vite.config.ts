import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// One self-contained script (CSS inlined) so exports work as a single file.
export default defineConfig({
  plugins: [react()],
  define: { 'process.env.NODE_ENV': '"production"' },
  // Always the production JSX runtime, also when the web or desktop dev server builds the viewer (apps/viewer/bundle.ts).
  esbuild: { jsxDev: false },
  build: {
    lib: { entry: 'src/main.tsx', name: 'GanttViewer', formats: ['iife'], fileName: () => 'viewer.js' },
    cssCodeSplit: false,
    outDir: 'dist',
    emptyOutDir: true,
    minify: true,
  },
});
