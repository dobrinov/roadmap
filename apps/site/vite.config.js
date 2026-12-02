import { defineConfig } from 'vite';

// The site is only a redirect to /tools/roadmap/, plus the icon and preview image at their old addresses.
export default defineConfig({
  base: './',
  server: { port: 5180 },
});
