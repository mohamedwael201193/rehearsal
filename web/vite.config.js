import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const path = (relative) => fileURLToPath(new URL(relative, import.meta.url));

export default defineConfig(({ mode }) => {
  const forge = mode === 'forge';
  return {
    root: path('.'),
    base: forge ? './' : '/',
    plugins: [react()],
    define: { __FORGE__: JSON.stringify(forge) },
    server: { fs: { allow: [path('..')] } },
    build: {
      outDir: forge ? path('../static/rehearsal-ui') : path('dist'),
      emptyOutDir: true,
      sourcemap: false,
      // Forge's CSP blocks inline scripts and data: fonts.
      modulePreload: { polyfill: false },
      assetsInlineLimit: 0,
    },
  };
});
