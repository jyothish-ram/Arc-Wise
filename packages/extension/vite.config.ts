import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';
import { copyFileSync, mkdirSync, existsSync, writeFileSync } from 'fs';

function copyStaticAssets() {
  return {
    name: 'copy-static-assets',
    writeBundle() {
      const distDir = resolve(__dirname, 'dist');
      if (!existsSync(distDir)) {
        mkdirSync(distDir, { recursive: true });
      }
      // Copy manifest
      copyFileSync(
        resolve(__dirname, 'src/manifest.json'),
        resolve(distDir, 'manifest.json')
      );
      // Create content-styles.css (injected into pages)
      const csDir = resolve(distDir, 'content-scripts');
      if (!existsSync(csDir)) {
        mkdirSync(csDir, { recursive: true });
      }
      // Minimal content script styles (selection toolbar, floating bar, overlay)
      writeFileSync(resolve(csDir, 'content-styles.css'), '/* Arc-Wise content styles injected at runtime */\n');

      // Ensure sandbox and offscreen dirs exist
      const sandboxDir = resolve(distDir, 'sandbox');
      if (!existsSync(sandboxDir)) mkdirSync(sandboxDir, { recursive: true });
      copyFileSync(
        resolve(__dirname, 'src/sandbox/sandbox.html'),
        resolve(sandboxDir, 'sandbox.html')
      );

      const offscreenDir = resolve(distDir, 'offscreen');
      if (!existsSync(offscreenDir)) mkdirSync(offscreenDir, { recursive: true });
      copyFileSync(
        resolve(__dirname, 'src/offscreen/index.html'),
        resolve(offscreenDir, 'index.html')
      );
    },
  };
}

function iifeContentScripts() {
  return {
    name: 'iife-content-scripts',
    renderChunk(code: string, chunk: { fileName: string }) {
      if (chunk.fileName.startsWith('content-scripts/')) {
        return {
          code: `(function(){\n${code}\n})();`,
          map: null
        };
      }
      return null;
    }
  };
}

export default defineConfig({
  root: resolve(__dirname, 'src'),
  plugins: [react(), copyStaticAssets(), iifeContentScripts()],
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src'),
      '@arc-wise/core': resolve(__dirname, '../core/src'),
    },
  },
  base: '',
  build: {
    outDir: resolve(__dirname, 'dist'),
    emptyOutDir: true,
    sourcemap: process.env.NODE_ENV === 'development' ? 'inline' : false,
    rollupOptions: {
      input: {
        'side-panel/index': resolve(__dirname, 'src/side-panel/index.html'),
        'options/index': resolve(__dirname, 'src/options/index.html'),
        'service-worker': resolve(__dirname, 'src/service-worker/index.ts'),
        'offscreen/offscreen': resolve(__dirname, 'src/offscreen/offscreen.ts'),
        'content-scripts/page-analyzer': resolve(__dirname, 'src/content-scripts/page-analyzer.ts'),
        'content-scripts/selection-toolbar': resolve(__dirname, 'src/content-scripts/selection-toolbar.ts'),
        'content-scripts/accessibility': resolve(__dirname, 'src/content-scripts/accessibility.ts'),
        'content-scripts/sidebar-injector': resolve(__dirname, 'src/content-scripts/sidebar-injector.ts'),
        'content-scripts/dom-agent': resolve(__dirname, 'src/content-scripts/dom-agent.ts'),
      },
      preserveEntrySignatures: 'strict',
      output: {
        entryFileNames: (chunkInfo) => {
          if (chunkInfo.name === 'service-worker') return 'service-worker.js';
          if (chunkInfo.name.startsWith('content-scripts/')) return '[name].js';
          if (chunkInfo.name.startsWith('offscreen/')) return '[name].js';
          return '[name].js';
        },
        chunkFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash][extname]',
      },
    },
  },
});
