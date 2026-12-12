import { defineConfig } from 'vitest/config';
import path from 'path';

export default defineConfig({
  resolve: {
    alias: {
      '@nexus-note/nexus-engine': path.resolve(__dirname, 'packages/nexus-engine/src'),
      '@nexus-note/nexus-utils': path.resolve(__dirname, 'packages/nexus-utils/src'),
      '@nexus-note/cm-ghost': path.resolve(__dirname, 'packages/cm-ghost/src'),
      '@nexus-note/ipc': path.resolve(__dirname, 'packages/ipc/src'),
      '@nexus-note/cache': path.resolve(__dirname, 'packages/cache/src'),
      '@nexus-note/theme': path.resolve(__dirname, 'packages/theme/src'),
    },
  },
  test: {
    globals: true,
    environment: 'node',
    include: [
      'tests/unit/**/*.test.ts',
      'packages/**/__tests__/**/*.test.ts',
    ],
    exclude: ['node_modules', 'dist', 'src-tauri'],
  },
});
