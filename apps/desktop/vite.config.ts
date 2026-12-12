import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import vue from '@vitejs/plugin-vue';
import { visualizer } from 'rollup-plugin-visualizer';
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { DESKTOP_DEV_PORT } from '../../scripts/lib/ports.mjs';

const require = createRequire(import.meta.url);

const isAnalyze = process.env.CI || process.env.ANALYZE_BUNDLE;
const desktopPkg = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, 'package.json'), 'utf8'),
);

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(desktopPkg.version || '0.1.2'),
  },
  envDir: path.resolve(__dirname, '../..'),
  base: './',
  plugins: [svelte(), vue()],

  worker: {
    format: 'es',
  },

  resolve: {
    alias: {
      $lib: path.resolve(__dirname, 'src/lib'),
      '@nexus-note/handlers/markdown': path.resolve(
        __dirname,
        '../../packages/handlers/markdown/src/index.ts',
      ),
      '@nexus-note/handlers': path.resolve(__dirname, '../../packages/handlers/src'),
      '@nexus-note/nexus-engine': path.resolve(__dirname, '../../packages/nexus-engine/src'),
      '@nexus-note/nexus-utils': path.resolve(__dirname, '../../packages/nexus-utils/src'),
      '@nexus-note/cm-ghost': path.resolve(__dirname, '../../packages/cm-ghost/src'),
      '@nexus-note/ipc': path.resolve(__dirname, '../../packages/ipc/src'),
      '@nexus-note/cache': path.resolve(__dirname, '../../packages/cache/src'),
      '@nexus-note/theme': path.resolve(__dirname, '../../packages/theme/src'),
      '@nexus-note/mermaid-host': path.resolve(__dirname, '../../packages/mermaid-host/src'),
      '@nexus-note/mermaid-worker': path.resolve(__dirname, '../../packages/mermaid-worker/src'),
      '@nexus-note/sanitize': path.resolve(__dirname, '../../packages/sanitize/src'),
      '@nexus-note/logger': path.resolve(__dirname, '../../packages/logger/src'),
      '@nexus-note/i18n': path.resolve(__dirname, '../../packages/i18n/src'),
      '@nexus-note/ai': path.resolve(__dirname, '../../packages/ai/src'),
      '@nexus-note/host-contract': path.resolve(
        __dirname,
        '../../packages/host-contract/src/index.ts',
      ),
      '@nexus-note/host-extension': path.resolve(
        __dirname,
        process.env.NEXUSNOTE_HOST_EXTENSION || './src/lib/host/oss-host.ts',
      ),
      ...(process.env.NEXUSNOTE_HOST_EXTENSION
        ? {
            '@tauri-apps/api/core': require.resolve('@tauri-apps/api/core'),
            '@tauri-apps/api/window': require.resolve('@tauri-apps/api/window'),
            '@tauri-apps/plugin-deep-link': require.resolve('@tauri-apps/plugin-deep-link'),
            '@tauri-apps/plugin-dialog': require.resolve('@tauri-apps/plugin-dialog'),
            '@tauri-apps/plugin-shell': require.resolve('@tauri-apps/plugin-shell'),
            '@tauri-apps/plugin-store': require.resolve('@tauri-apps/plugin-store'),
          }
        : {}),
      ...(process.env.NEXUSNOTE_EXTRA_ALIAS_NAME && process.env.NEXUSNOTE_EXTRA_ALIAS_TARGET
        ? {
            [process.env.NEXUSNOTE_EXTRA_ALIAS_NAME]: path.resolve(
              __dirname,
              process.env.NEXUSNOTE_EXTRA_ALIAS_TARGET,
            ),
          }
        : {}),
      ...(process.env.NEXUSNOTE_EXTRA_ALIASES_JSON
        ? (JSON.parse(process.env.NEXUSNOTE_EXTRA_ALIASES_JSON) as Record<string, string>)
        : {}),
    },
  },

  server: {
    port: DESKTOP_DEV_PORT,
    strictPort: true,
    fs: {
      allow: [
        path.resolve(__dirname, '../..'),
        ...(process.env.NEXUSNOTE_COMMERCIAL_DIR
          ? [path.resolve(process.env.NEXUSNOTE_COMMERCIAL_DIR)]
          : []),
      ],
    },
    hmr: {
      protocol: 'ws',
      host: 'localhost',
      port: DESKTOP_DEV_PORT,
    },
    warmup: {
      clientFiles: ['./src/main.ts'],
    },
  },

  optimizeDeps: {
    include: [
      'svelte',
      'vue',
      '@milkdown/crepe',
      '@milkdown/kit',
      'katex',
      '@codemirror/state',
      '@codemirror/view',
      '@codemirror/language',
      '@codemirror/commands',
      '@codemirror/autocomplete',
      '@codemirror/lang-markdown',
      '@tauri-apps/api',
      'mermaid',
      'dayjs',
    ],
    exclude: [
      '@nexus-note/document-core',
      '@nexus-note/handlers',
      '@nexus-note/nexus-engine',
      '@nexus-note/nexus-utils',
      '@nexus-note/cm-ghost',
      '@nexus-note/ipc',
      '@nexus-note/cache',
      '@nexus-note/theme',
      '@nexus-note/sanitize',
      '@nexus-note/logger',
      '@nexus-note/i18n',
      '@nexus-note/mermaid-host',
      '@nexus-note/ai',
      '@nexus-note/host-contract',
      '@nexus-note/host-extension',
      '@tauri-apps/plugin-dialog',
    ],
  },

  build: {
    target: 'es2022',
    outDir: 'dist',
    cssCodeSplit: false,
    minify: 'esbuild',
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      plugins: isAnalyze
        ? [visualizer({ filename: 'dist/stats.html', gzipSize: true, brotliSize: true })]
        : [],
      output: {
        manualChunks(id: string): string | undefined {
          if (id.includes('/@milkdown/') || id.includes('\\@milkdown\\')) {
            return 'milkdown';
          }
          if (id.includes('/vue/') || id.includes('\\vue\\')) {
            return 'vue-runtime';
          }
          if (
            id.includes('/@codemirror/state') ||
            id.includes('/@codemirror/view') ||
            id.includes('/@codemirror/language') ||
            id.includes('/@codemirror/commands') ||
            id.includes('/@codemirror/autocomplete') ||
            id.includes('/@codemirror/lang-markdown')
          ) {
            return 'codemirror-core';
          }
          if (id.includes('/katex/')) {
            return 'katex';
          }
          if (id.includes('/svelte/') && !id.includes('/@sveltejs/')) {
            return 'svelte-runtime';
          }
          return undefined;
        },
      },
    },
  },
});
