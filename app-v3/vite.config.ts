import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

// Publié sur GitHub Pages : https://yuur-i.github.io/Mobcash/v3/
// La construction écrit index.html et assets/ dans ../v3 (à côté de v3/db, qui n'est pas touché).
export default defineConfig({
  base: '/Mobcash/v3/',
  plugins: [svelte()],
  build: { outDir: '../v3', emptyOutDir: false, assetsDir: 'assets', target: 'es2020' }
});
