import { createReadStream } from 'node:fs';
import { cp, mkdir, stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const uiRoot = fileURLToPath(new URL('.', import.meta.url));
const legacyRoot = resolve(uiRoot, 'legacy');
const distRoot = resolve(uiRoot, 'dist');

const contentTypes: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
};

function safeLegacyPath(requestPath: string): string | null {
  const decoded = decodeURIComponent(requestPath.split('?')[0] ?? '').replace(/^\/+/, '');
  const mapped = decoded === 'legacy-index.html'
    ? 'index.html'
    : decoded === 'legacy-login.html'
      ? 'login.html'
      : decoded;
  const candidate = resolve(legacyRoot, mapped);
  return candidate === legacyRoot || candidate.startsWith(`${legacyRoot}${sep}`) ? candidate : null;
}

function legacyCompatibilityPlugin(): Plugin {
  return {
    name: 'remotee-legacy-compatibility-assets',
    configureServer(server) {
      server.middlewares.use('/assets', async (request, response, next) => {
        const source = safeLegacyPath(request.url ?? '');
        if (!source) return next();
        try {
          const info = await stat(source);
          if (!info.isFile()) return next();
          response.statusCode = 200;
          response.setHeader('Content-Type', contentTypes[extname(source)] ?? 'application/octet-stream');
          response.setHeader('Cache-Control', 'no-store');
          createReadStream(source).pipe(response);
        } catch {
          next();
        }
      });
    },
    async closeBundle() {
      const assetsRoot = resolve(distRoot, 'assets');
      await mkdir(assetsRoot, { recursive: true });
      for (const directory of ['screens', 'symbol']) {
        await cp(resolve(legacyRoot, directory), resolve(assetsRoot, directory), { recursive: true });
      }
      const rootAssets = [
        'activity-storage.css', 'app.js', 'audit-workspace.js', 'chat.js', 'command-palette.js',
        'i18n-catalog.js', 'i18n.js', 'login.css',
        'login.js', 'motion.css', 'private-drive.css', 'private-drive.js', 'quality.css',
        'security-access.css', 'security-center.js', 'shell.css', 'styles.css', 'tokens.css',
        'ui-feedback.js',
      ];
      await Promise.all(rootAssets.map((name) => cp(resolve(legacyRoot, name), resolve(assetsRoot, name))));
      await Promise.all([
        cp(resolve(legacyRoot, '404.html'), resolve(distRoot, '404.html')),
        cp(resolve(legacyRoot, 'index.html'), resolve(assetsRoot, 'legacy-index.html')),
        cp(resolve(legacyRoot, 'login.html'), resolve(assetsRoot, 'legacy-login.html')),
      ]);
    },
  };
}

export default defineConfig({
  root: uiRoot,
  plugins: [react(), tailwindcss(), legacyCompatibilityPlugin()],
  publicDir: false,
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: process.env.VITE_API_PROXY ?? 'http://127.0.0.1:8080',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: distRoot,
    emptyOutDir: true,
    target: 'es2023',
    sourcemap: true,
  },
});
