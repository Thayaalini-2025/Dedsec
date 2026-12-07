import { Router } from 'express';
import { get, save } from '../store.js';
import { INTERVALS, runAlertCheck, setSchedule, markSeen, defaultSchedule } from '../alerts.js';

export function alertsRouter(searchOptions = {}) {
  const r = Router();

  r.get('/alerts', (_req, res) => {
    const db = get();
    if (!db.schedule) { db.schedule = defaultSchedule(); save(); }
    res.json({
      schedule: db.schedule,
      intervals: INTERVALS,
      alerts: db.alerts,
      unseen: db.alerts.filter(a => !a.seen).length,
    });
  });

  r.put('/alerts/schedule', (req, res) => {
    const schedule = setSchedule(req.body || {});
    res.json({ schedule });
  });

  // Run a check now (also what the background scheduler calls on its own timer).
  r.post('/alerts/check', async (_req, res) => {
    try {
      const out = await runAlertCheck(searchOptions);
      res.json({ ...out, schedule: get().schedule, alerts: get().alerts });
    } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
  });

  r.post('/alerts/seen', (_req, res) => res.json({ marked: markSeen() }));

  return r;
}
