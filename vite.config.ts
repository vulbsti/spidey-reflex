import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';

function diagnosticRecorderPlugin(): Plugin {
  return {
    name: 'reflex-diagnostic-recorder',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (
          req.method !== 'POST' ||
          (!req.url?.startsWith('/api/save-diagnostic-video') &&
            !req.url?.startsWith('/api/save-diagnostic-json'))
        ) {
          next();
          return;
        }

        const urlObj = new URL(req.url, 'http://localhost');
        const rawId = urlObj.searchParams.get('id') ?? String(Date.now());
        const safeId = rawId.replace(/[^a-zA-Z0-9_-]/g, '');
        const isVideo = urlObj.pathname.endsWith('video');
        const ext = isVideo ? 'webm' : 'json';

        const diagDir = path.resolve(process.cwd(), 'diagnostics');
        fs.mkdirSync(diagDir, { recursive: true });
        const filePath = path.join(diagDir, `session-${safeId}.${ext}`);

        const chunks: Buffer[] = [];
        req.on('data', (chunk: Buffer) => chunks.push(chunk));
        req.on('end', () => {
          try {
            fs.writeFileSync(filePath, Buffer.concat(chunks));
            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: true, filePath }));
          } catch (err) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(
              JSON.stringify({
                ok: false,
                error: err instanceof Error ? err.message : 'Write failed',
              })
            );
          }
        });
      });
    },
  };
}

export default defineConfig({
  plugins: [diagnosticRecorderPlugin()],
  server: {
    port: 5173,
    open: false,
  },
  build: {
    target: 'es2022',
    rollupOptions: { input: ["index.html", "classic.html"] },
  },
});
