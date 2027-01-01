import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';

// Lets the scanner use several processor cores. GitHub Pages can't send these
// headers, so there public/sw.js adds them.
const headers = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' };

const commit = process.env.GITHUB_SHA?.slice(0, 7) ?? 'local';

export default defineConfig({
  define: { __VERSION__: JSON.stringify(`${new Date().toISOString().slice(0, 10)} ${commit}`) },
  server: { headers },
  base: './', // works from any GitHub Pages sub-path
  plugins: [preact()],
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['onnxruntime-web'] },
  build: { target: 'es2022', assetsInlineLimit: 40_000, chunkSizeWarningLimit: 1500 },
});
