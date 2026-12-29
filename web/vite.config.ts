import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: { chunkSizeWarningLimit: 1500 },
  // "npm run dev": the UI runs on port 5173 and asks the Go app for data.
  server: { proxy: { '/api': 'http://127.0.0.1:8080' } },
});
