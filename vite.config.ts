import { defineConfig } from 'vite';

export default defineConfig({
  base: './', // どの階層に置いても動くよう相対パスで出力
  server: { port: 5173 },
  build: { target: 'es2022', chunkSizeWarningLimit: 1800, assetsInlineLimit: 0 }
});
