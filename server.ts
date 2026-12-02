import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import cors from 'cors';
import helmet from 'helmet';
import { createServer as createViteServer } from 'vite';
import { buildApiRouter, createNotification } from './server/routes';
import { attachWebSocketServer } from './server/ws';
import { db } from './server/db';

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

async function startServer(): Promise<void> {
  const app = express();
  const server = http.createServer(app);

  // Attach WebSocket server on same port (3000)
  attachWebSocketServer(server);

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
    })
  );
  app.use(
    cors({
      origin: process.env.CORS_ORIGIN || true,
      credentials: true,
    })
  );
  app.use(express.json({ limit: '8mb' }));
  app.use(express.urlencoded({ extended: true }));

  // Serve uploaded complaint/resolution photos safely
  app.use('/uploads', express.static(path.resolve(process.cwd(), 'uploads')));

  // Versioned REST API
  app.use('/api', buildApiRouter());

  // Centralized error handler
  app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('[SmartWaste API Error]', err.message);
    res.status(400).json({ success: false, error: err.message || 'Internal server error' });
  });

  // Automated reminder job: checks upcoming pickups once per minute with idempotency keys
  const runReminderSweep = () => {
    try {
      const now = new Date();
      const dow = now.getDay();
      const dateKey = now.toISOString().slice(0, 10);
      const schedules = db
        .prepare(
          `SELECT cs.id, cs.ward_id, cs.street_id, cs.start_time, cs.end_time, wc.name as cat_name
           FROM collection_schedules cs
           JOIN waste_categories wc ON wc.id = cs.waste_category_id
           WHERE cs.day_of_week = ? AND cs.status = 'scheduled'`
        )
        .all(dow) as Array<{ id: string; ward_id: string; street_id: string | null; start_time: string; end_time: string; cat_name: string }>;

      for (const s of schedules) {
        const citizens = s.street_id
          ? (db.prepare('SELECT user_id FROM user_locations WHERE street_id = ?').all(s.street_id) as Array<{ user_id: string }>)
          : (db.prepare('SELECT user_id FROM user_locations WHERE ward_id = ?').all(s.ward_id) as Array<{ user_id: string }>);
        for (const c of citizens) {
          createNotification({
            userId: c.user_id,
            eventType: 'collection_reminder',
            title: `Today's ${s.cat_name} Collection`,
            message: `Scheduled pickup window: ${s.start_time} – ${s.end_time}. Keep segregated waste accessible.`,
            idempotencyKey: `daily-rem:${dateKey}:${s.id}:${c.user_id}`,
          });
        }
      }
    } catch {
      // Non-fatal background sweep
    }
  };
  setTimeout(runReminderSweep, 4000);
  setInterval(runReminderSweep, 60 * 1000);

  if (!isProd) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`SmartWaste server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
