import { defineConfig } from 'vite';

// Relative base so the site works at https://dobrinov.github.io/roadmap/ and on a custom domain.
export default defineConfig({
  base: './',
  server: { port: 5180 },
});
