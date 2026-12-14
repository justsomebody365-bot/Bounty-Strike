import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig(({ mode }) => ({
  base: './',
  build: mode === 'single'
    ? { outDir: 'dist-single', assetsInlineLimit: 100000000, cssCodeSplit: false, chunkSizeWarningLimit: 4000 }
    : { outDir: 'dist', chunkSizeWarningLimit: 1500, target: 'es2020' },
  plugins: mode === 'single' ? [viteSingleFile()] : [],
  server: { host: true, proxy: { '/ws': { target: 'ws://localhost:8080', ws: true }, '/api': 'http://localhost:8080' } },
}));
