import { defineConfig } from 'vitest/config';
import path from 'path';

const svelteStubPlugin = {
  name: 'vitest-svelte-stub',
  load(id: string) {
    if (id.endsWith('.svelte')) {
      return 'export default function SvelteComponentStub() { return null; }';
    }
  },
};

export default defineConfig({
  plugins: [svelteStubPlugin],
  resolve: {
    alias: {
      '@nexus-note/document-core': path.resolve(__dirname, 'packages/document-core/src'),
      '@nexus-note/handlers/markdown': path.resolve(
        __dirname,
        'packages/handlers/markdown/src/index.ts',
      ),
      '@nexus-note/handlers/handler-specs': path.resolve(
        __dirname,
        'packages/handlers/src/handler-specs.ts',
      ),
      '@nexus-note/handlers': path.resolve(__dirname, 'packages/handlers/src'),
      '@nexus-note/nexus-engine': path.resolve(__dirname, 'packages/nexus-engine/src'),
      '@nexus-note/nexus-utils': path.resolve(__dirname, 'packages/nexus-utils/src'),
      '@nexus-note/cm-ghost': path.resolve(__dirname, 'packages/cm-ghost/src'),
      '@nexus-note/ipc': path.resolve(__dirname, 'packages/ipc/src'),
      '@nexus-note/cache': path.resolve(__dirname, 'packages/cache/src'),
      '@nexus-note/theme': path.resolve(__dirname, 'packages/theme/src'),
      '@nexus-note/sanitize': path.resolve(__dirname, 'packages/sanitize/src'),
      '@nexus-note/mermaid-host': path.resolve(__dirname, 'packages/mermaid-host/src'),
      '@nexus-note/mermaid-worker': path.resolve(__dirname, 'packages/mermaid-worker/src'),
      '@nexus-note/logger': path.resolve(__dirname, 'packages/logger/src'),
      '@nexus-note/i18n': path.resolve(__dirname, 'packages/i18n/src'),
      '@nexus-note/ai': path.resolve(__dirname, 'packages/ai/src'),
      '@nexus-note/host-contract': path.resolve(__dirname, 'packages/host-contract/src'),
      '@nexus-note/host-extension':
        process.env.NEXUSNOTE_HOST_EXTENSION ||
        path.resolve(__dirname, 'apps/desktop/src/lib/host/oss-host.ts'),
    },
  },
  test: {
    globals: true,
    environment: 'node',
    testTimeout: 30_000,
    hookTimeout: 120_000,
    setupFiles: ['tests/setup/dom.ts'],
    include: [
      'tests/unit/**/*.test.ts',
      'packages/**/__tests__/**/*.test.ts',
    ],
    exclude: ['**/node_modules/**', 'dist', 'src-tauri'],
  },
});
