import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const API_PROXY_TARGET = 'http://localhost:8080';
const WEB_PORT = 5173;

const apiProxy = {
  '/api': {
    target: API_PROXY_TARGET,
    changeOrigin: true,
    ws: true,
  },
};

export default defineConfig({
  plugins: [react()],
  server: {
    port: WEB_PORT,
    proxy: apiProxy,
  },
  preview: {
    port: WEB_PORT,
    proxy: apiProxy,
  },
});
