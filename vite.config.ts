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

const MEDIAPIPE_WASM_FILES = [
  'vision_wasm_internal.js',
  'vision_wasm_internal.wasm',
  'vision_wasm_nosimd_internal.js',
  'vision_wasm_nosimd_internal.wasm',
];

function mediapipeWasmPlugin(): Plugin {
  const srcDir = path.resolve(
    process.cwd(),
    'node_modules/@mediapipe/tasks-vision/wasm'
  );
  let outDir = path.resolve(process.cwd(), 'dist');
  let shouldCopyOnBuild = false;

  return {
    name: 'reflex-mediapipe-wasm',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
      shouldCopyOnBuild = config.command === 'build' && !process.env.VITEST;
    },
    configureServer(server) {
      server.middlewares.use('/mediapipe/wasm', (req, res, next) => {
        const cleanName = path.basename((req.url ?? '').split('?')[0]);
        if (!MEDIAPIPE_WASM_FILES.includes(cleanName)) {
          next();
          return;
        }
        const filePath = path.join(srcDir, cleanName);
        if (!fs.existsSync(filePath)) {
          next();
          return;
        }
        res.setHeader(
          'Content-Type',
          cleanName.endsWith('.wasm')
            ? 'application/wasm'
            : 'application/javascript; charset=utf-8'
        );
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        fs.createReadStream(filePath).pipe(res);
      });
    },
    closeBundle() {
      if (!shouldCopyOnBuild) return;
      const targetDir = path.join(outDir, 'mediapipe/wasm');
      fs.mkdirSync(targetDir, { recursive: true });
      for (const file of MEDIAPIPE_WASM_FILES) {
        const from = path.join(srcDir, file);
        if (fs.existsSync(from)) {
          fs.copyFileSync(from, path.join(targetDir, file));
        }
      }
    },
  };
}

export default defineConfig({
  plugins: [diagnosticRecorderPlugin(), mediapipeWasmPlugin()],
  server: {
    port: 5173,
    open: false,
  },
  build: {
    target: 'es2022',
    rollupOptions: {
      input:
        process.env.VITE_DEV_TOOLS === 'true'
          ? ['index.html', 'classic.html']
          : ['index.html'],
    },
  },
});
