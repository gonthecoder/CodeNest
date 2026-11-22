import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  envDir: '../..',
  server: { port: 5173 },
  build: {
    rollupOptions: {
      output: {
        // Stable vendor chunks cache across deploys; react-markdown stays out so it follows the lazy routes.
        manualChunks: {
          react: ['react', 'react-dom', 'react-router-dom'],
          query: ['@tanstack/react-query'],
          socket: ['socket.io-client'],
        },
      },
    },
  },
});
