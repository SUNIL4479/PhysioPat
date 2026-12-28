import 'dotenv/config';
import 'express-async-errors';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import { createAdminRouter } from './server/adminRoutes.ts';
import { getDb } from './server/db.ts';
import { errorHandler, log, requestObservability } from './server/observability.ts';
import { createApiRouter, type GoogleTokenVerifier } from './server/routes.ts';
import { assertProductionSecrets, corsPolicy, securityHeaders } from './server/security.ts';

export async function createApp(dbPath?: string, verifyGoogleToken?: GoogleTokenVerifier) {
  assertProductionSecrets();
  const app = express();
  app.set('trust proxy', 1);

  app.use(requestObservability);
  app.use(securityHeaders);
  app.use(corsPolicy);
  app.use(express.json({ limit: '2mb' }));

  const db = await getDb(dbPath);
  app.use('/api/v1', createApiRouter(db, verifyGoogleToken));
  app.use('/api/v1/admin', createAdminRouter(db));
  app.use('/api/v1', (req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found', requestId: req.requestId });
  });
  app.use(errorHandler);

  return { app, db };
}

async function startServer() {
  const { app, db } = await createApp();
  const isProd = process.env.NODE_ENV === 'production';
  const PORT = Number(process.env.PORT || 3000);
  let vite: Awaited<ReturnType<typeof createViteServer>> | undefined;

  if (!isProd) {
    vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(
      express.static(distDir, {
        maxAge: '1y',
        immutable: true,
        setHeaders(res, filePath) {
          if (filePath.endsWith('index.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    log('info', 'server_started', { port: PORT, environment: isProd ? 'production' : 'development' });
  });

  const shutdown = async (signal: string) => {
    log('info', 'server_shutdown', { signal });
    httpServer.close(async () => {
      if (vite) await vite.close();
      await db.close();
      process.exit(0);
    });
  };
  process.once('SIGTERM', () => void shutdown('SIGTERM'));
  process.once('SIGINT', () => void shutdown('SIGINT'));
}

if (process.argv[1] && process.argv[1].endsWith('server.ts')) {
  startServer().catch((err) => {
    console.error('Failed to start PhysioConnect server:', err);
    process.exit(1);
  });
}
