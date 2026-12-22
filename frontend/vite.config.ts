import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// В production сборка раздаётся nginx из сервиса `web`, который сам проксирует
// /api на backend. Dev-сервер Vite делает то же самое, чтобы не было CORS.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:8000',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
