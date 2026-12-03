// Dashboard numbers (feature 5): applications sent, response rate, stage counts, and pipeline context.
// All deterministic arithmetic over the store — no AI, no guessing.
import { Router } from 'express';
import { get } from '../store.js';
import { STAGES, daysIdle } from '../tracker.js';

export function dashboardStats(db, now = Date.now()) {
  const apps = db.applications;
  const replied = apps.filter(a => a.reply).length;
  const interviewing = apps.filter(a => /Interview|Final/.test(a.stage)).length;
  const offers = apps.filter(a => a.stage === 'Offer').length;
  const rejected = apps.filter(a => a.stage === 'Rejected').length;
  const active = apps.filter(a => !['Offer', 'Rejected'].includes(a.stage)).length;
  const stageCounts = Object.fromEntries(STAGES.map(s => [s, apps.filter(a => a.stage === s).length]));
  // Median days idle across active applications, so one stale app can't skew the average.
  const idles = apps.filter(a => !['Offer', 'Rejected'].includes(a.stage)).map(a => daysIdle(a, now)).sort((x, y) => x - y);
  const medianIdle = idles.length ? idles[Math.floor((idles.length - 1) / 2)] : null;
  return {
    applicationsSent: apps.length,
    responses: replied,
    responseRate: apps.length ? Math.round(100 * replied / apps.length) : 0,
    interviewing, offers, rejected, active,
    stageCounts,
    medianDaysIdle: medianIdle,
    shortlistUndecided: db.jobs.filter(j => !db.decisions[j.id]).length,
    interested: db.jobs.filter(j => db.decisions[j.id] === 'interested').length,
    awaitingReview: db.drafts.filter(d => d.status !== 'approved' && d.status !== 'cancelled').length,
    unseenAlerts: db.alerts.filter(a => !a.seen).length,
  };
}

export const dashboardRouter = Router();

dashboardRouter.get('/dashboard', (_req, res) => {
  res.json({ stats: dashboardStats(get()) });
});
