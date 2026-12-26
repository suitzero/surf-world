import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    outDir: 'dist',
    rollupOptions: {
      input: {
        main: 'index.html',
        wavelab: 'wavelab.html',
        tank: 'tank.html',
        studio: 'studio.html',
        why: 'why.html',
      },
    },
  },
});
