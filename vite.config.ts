import { defineConfig } from 'vite';
export default defineConfig({ server: { host: '0.0.0.0', port: 5173, proxy: { '/api': 'http://127.0.0.1:8787', '/ws': { target: 'ws://127.0.0.1:8787', ws: true } } }, build: { outDir: 'dist/client', chunkSizeWarningLimit: 1800 }, test: { include: ['tests/**/*.test.ts', 'server/**/*.test.ts'] } } as any);
