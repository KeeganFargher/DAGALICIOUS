import { defineConfig } from 'vite';

// Dev-time proxy so the surface never hard-codes the engine origin and CORS stays out of the
// demo entirely; a deployed surface would sit behind the same gateway as the API.
export default defineConfig({
  server: {
    proxy: {
      '/api': {
        target: 'http://localhost:3000',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
    },
  },
});
