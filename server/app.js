import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { profileRouter } from './routes/profile.js';
import { jobsRouter } from './routes/jobs.js';
import { draftsRouter } from './routes/drafts.js';
import { memoryRouter } from './routes/memory.js';
import { applicationsRouter } from './routes/applications.js';
import { alertsRouter } from './routes/alerts.js';
import { dashboardRouter } from './routes/dashboard.js';
import { runWithSession, newSessionId, validSessionId } from './store.js';
import { defaultSchedule, isDue, runAlertCheck } from './alerts.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

// One cookie per visitor. store.js uses the id to keep each visitor's data separate.
function sessionMiddleware(req, res, next) {
  const m = /(?:^|;\s*)jsc_sid=([^;]+)/.exec(req.headers.cookie || '');
  let id = m && m[1];
  if (!validSessionId(id)) {
    id = newSessionId();
    res.setHeader('Set-Cookie', `jsc_sid=${id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000`);
  }
  runWithSession(id, next);
}

export function createApp({ searchOptions, sessions = false } = {}) {  const app = express();
  app.use(express.json({ limit: '1mb' }));
    if (sessions) app.use(sessionMiddleware);
  app.get('/api/health', (_req, res) => res.json({ ok: true }));
  // feature routers are mounted here, one per commit
  app.use('/api', profileRouter);
  app.use('/api', jobsRouter(searchOptions));
  app.use('/api', draftsRouter);
  app.use('/api', memoryRouter);
  app.use('/api', applicationsRouter);
  app.use('/api', alertsRouter(searchOptions));
  app.use('/api', dashboardRouter);
  app.use(express.static(path.join(root, 'public')));
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));
  app.use((err, _req, res, _next) => {
    if (!err.status || err.status >= 500) console.error(err);
    res.status(err.status || 500).json({ error: err.message || 'Server error' });
  });
  return app;
}

// Background loop for scheduled searches (feature 3). Every 10 minutes it checks each
// loaded session store; a schedule that is on and past its interval runs one search and
// collects new matches as alerts. It never submits anything, and sessions with the
// schedule off are skipped without touching the network.
export function startScheduler({ searchOptions = {}, intervalMs = 10 * 60 * 1000, dbs } = {}) {
  const tick = async () => {
    for (const [id, db] of dbs) {
      if (!db.schedule) db.schedule = defaultSchedule();
      if (!isDue(db)) continue;
      try {
        await runWithSession(id, () => runAlertCheck(searchOptions));
        console.log(`Scheduled search ran for session ${id}: ${db.schedule.lastResult?.newCount ?? 0} new matches.`);
      } catch (e) { console.error(`Scheduled search failed for session ${id}:`, e.message); }
    }
  };
  const t = setInterval(tick, intervalMs);
  t.unref?.();
  return { stop: () => clearInterval(t) };
}
