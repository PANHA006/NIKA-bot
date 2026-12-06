import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  // អាន .env របស់ frontend បើមាន (VITE_API_TARGET) — default ត្រូវនឹង PORT របស់ backend
  const env = loadEnv(mode, process.cwd(), '');
  const apiTarget = env.VITE_API_TARGET || `http://localhost:${env.BACKEND_PORT || 5000}`;
  const devPort = Number(env.FRONTEND_PORT || env.VITE_PORT || 3000);

  return {
    plugins: [react()],
    server: {
      port: devPort,
      proxy: {
        '/api': {
          target: apiTarget,
          changeOrigin: true,
          timeout: 60000,
          proxyTimeout: 60000,
        },
      },
    },
  };
});
