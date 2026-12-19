import { defineConfig } from 'vitest/config';

export default defineConfig({
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    rollupOptions: { input: { landing: 'index.html', app: 'app/index.html', demo: 'demo/index.html' } },
  },
  test: { include: ['tests/unit/**/*.test.ts'] },
});
