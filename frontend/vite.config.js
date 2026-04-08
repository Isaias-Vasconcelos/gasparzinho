import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const backend = env.VITE_DEV_BACKEND_URL || 'http://localhost:3001';
  const isElectronBuild = mode === 'electron';

  return {
    // Em file:// (Electron), assets precisam ser relativos para evitar tela branca.
    base: isElectronBuild ? './' : '/',
    plugins: [react()],
    server: {
      proxy: {
        '/api': {
          target: backend,
          changeOrigin: true
        }
      }
    }
  };
});
