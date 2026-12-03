// Scheduled searches and new-match alerts (feature 3). The user opts in to a schedule;
// each run is the same search the Shortlist does, and anything never seen before becomes an alert.
// Nothing here submits or contacts anyone — it only collects postings into an alert list.
import { get, save, uid } from './store.js';
import { searchJobs } from './jobs/search.js';
import { withMatch } from './match.js';

export const INTERVALS = [6, 12, 24, 48, 168]; // hours; the UI offers these
const MAX_ALERTS = 50;

export function defaultSchedule() {
  return { enabled: false, intervalHours: 24, lastRunAt: null, lastResult: null };
}

// A schedule is due when it is on, a profile exists, and the interval has elapsed.
export function isDue(db, now = Date.now()) {
  const s = db.schedule;
  if (!s?.enabled || !db.profile) return false;
  if (!s.lastRunAt) return true;
  return now - new Date(s.lastRunAt).getTime() >= s.intervalHours * 3600000;
}

// One check: run the search, score it, and turn jobs never seen before into alerts.
// Returns { newCount, total } or throws with a friendly message when there is nothing to search for.
export async function runAlertCheck(searchOptions = {}, now = new Date()) {
  const db = get();
  if (!db.schedule) db.schedule = defaultSchedule();
  if (!db.profile) throw Object.assign(new Error('Upload your resume first so the search knows what to look for.'), { status: 409 });

  const result = await searchJobs(db.profile, db.filters, searchOptions);
  const known = new Set(db.knownJobIds);
  const fresh = result.jobs.filter(j => !known.has(j.id));
  const scored = db.profile ? withMatch(fresh, db.profile) : fresh.map(j => ({ ...j, match: null }));

  const alerts = scored.map(j => ({
    id: uid('al'), jobId: j.id, company: j.company || '', title: j.title || '', url: j.url || '',
    score: j.match ? j.match.score : null, reason: j.match ? j.match.reason : '', foundAt: now.toISOString(), seen: false,
  }));

  db.alerts = [...alerts, ...db.alerts].slice(0, MAX_ALERTS);
  db.knownJobIds = [...new Set([...known, ...result.jobs.map(j => j.id)])];

  // Keep Interested work in progress on the shortlist, same rule as a manual search.
  const keep = db.jobs.filter(j => db.decisions[j.id] === 'interested' && !result.jobs.some(n => n.id === j.id));
  db.jobs = [...result.jobs, ...keep];

  db.schedule.lastRunAt = now.toISOString();
  db.schedule.lastResult = {
    at: db.schedule.lastRunAt, newCount: alerts.length, total: result.jobs.length,
    sources: result.status,
  };
  save();
  return { newCount: alerts.length, total: result.jobs.length, sources: result.status };
}

export function setSchedule({ enabled, intervalHours }) {
  const db = get();
  if (!db.schedule) db.schedule = defaultSchedule();
  if (enabled !== undefined) db.schedule.enabled = Boolean(enabled);
  if (intervalHours !== undefined) {
    const h = Number(intervalHours);
    if (!INTERVALS.includes(h)) throw Object.assign(new Error('Choose one of the offered intervals.'), { status: 400 });
    db.schedule.intervalHours = h;
  }
  save();
  return db.schedule;
}

export function markSeen() {
  const db = get();
  const n = db.alerts.filter(a => !a.seen).length;
  db.alerts.forEach(a => { a.seen = true; });
  save();
  return n;
}
