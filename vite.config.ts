import { defineConfig } from 'vite';

// Relative paths, so the build works at any address (GitHub Pages serves from a subfolder).
export default defineConfig({
  base: './',
  build: { target: 'es2021' },
});
