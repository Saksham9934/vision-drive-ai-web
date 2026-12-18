import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base './' keeps asset URLs relative, so the same build works on Vercel, Render and any sub-path.
export default defineConfig({
  plugins: [react()],
  base: './',
  worker: { format: 'es' }, // the audio synthesis worker is an ES module worker (new Worker(new URL(...), { type: 'module' }))
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1200,
    rollupOptions: { output: { manualChunks: { three: ['three'] } } },
  },
});
