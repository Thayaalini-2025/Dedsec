// Runs the sources in parallel, applies the user's filters and returns a de-duplicated list.
// A failing source never breaks the search; its status is reported back to the UI instead.
import { LIVE, sample } from './sources.js';

const SENIORITY_ORDER = ['junior', 'mid', 'senior', 'lead', 'director'];
const STOP = new Set(['senior', 'sr', 'junior', 'jr', 'lead', 'principal', 'staff', 'associate', 'the', 'and', 'of', 'for', 'a']);

// What to look for when the user gives no keywords: their most recent job title, minus seniority words.
export function deriveQuery(profile, filters = {}) {
  if (filters.keywords?.trim()) return filters.keywords.trim();
  const t = profile?.experience?.[0]?.title || '';
  return t.split(/\s+/).filter(w => !STOP.has(w.toLowerCase())).join(' ');
}

export function queryTerms(query) {
  return query.toLowerCase().split(/[^a-z0-9+#.]+/).filter(w => w.length > 2 && !STOP.has(w));
}

function relevant(job, terms) {
  if (!terms.length) return true;
  const hay = `${job.title} ${job.tags.join(' ')}`.toLowerCase();
  // crude stem so "analyst" also finds "analytics"
  return terms.some(t => hay.includes(t.length > 5 ? t.slice(0, Math.max(5, t.length - 3)) : t));
}

// Returns null if the job passes, else a short reason (useful for tests and debugging).
export function rejectReason(job, f = {}, terms = []) {
  if (!relevant(job, terms)) return 'not relevant';
  if (f.workModes?.length && job.workMode !== 'unknown' && !f.workModes.includes(job.workMode)) return 'work mode';
  if (f.location?.trim() && job.workMode !== 'remote') {
    const want = f.location.toLowerCase().split(',')[0].trim();
    if (!job.location.toLowerCase().includes(want)) return 'location';
  }
  if (f.salaryMin && job.salary && job.salary.max < f.salaryMin) return 'salary'; // unlisted salary is kept
  if (f.seniority?.length && !f.seniority.includes(job.seniority)) return 'seniority';
  if (f.industry?.trim()) {
    const ind = f.industry.toLowerCase();
    if (!`${job.tags.join(' ')} ${job.description} ${job.company}`.toLowerCase().includes(ind)) return 'industry';
  }
  if (f.skills?.length) {
    const d = job.description.toLowerCase();
    if (!f.skills.some(s => d.includes(s.toLowerCase()))) return 'skills';
  }
  return null;
}

export function dedupe(jobs) {
  const seen = new Map();
  for (const j of jobs) {
    const k = `${j.company}|${j.title}`.toLowerCase().replace(/[^a-z0-9|]/g, '');
    if (!seen.has(k)) seen.set(k, j);
  }
  return [...seen.values()];
}

// Real postings only by default. The fictional sample feed (example.com links) is opt-in with
// SAMPLE_JOBS=on, e.g. for offline development, and otherwise appears only as a fallback when
// no live source is configured or every configured source fails.
export async function searchJobs(profile, filters = {}, { fetchFn = fetch, sources = LIVE, withSample = process.env.SAMPLE_JOBS === 'on' } = {}) {
  const query = deriveQuery(profile, filters);
  const terms = queryTerms(query);
  const settled = await Promise.allSettled(sources.map(s => s.fetch({ query }, fetchFn)));
  const status = [];
  let all = [];
  settled.forEach((r, i) => {
    if (r.status === 'fulfilled') { all.push(...r.value); status.push({ name: sources[i].name, ok: true, count: r.value.length }); }
    else status.push({ name: sources[i].name, ok: false, error: String(r.reason?.message || r.reason).slice(0, 120) });
  });
  // The sample feed is a fallback, never a mix-in: real jobs win whenever any live
  // source answers. Besides an explicit SAMPLE_JOBS=on, samples appear only with no
  // sources configured or when they all fail, so fake jobs never pollute real results.
  if (withSample || !sources.length || (all.length === 0 && status.some(s => !s.ok))) {
    const r = await sample.fetch({ query }, fetchFn);
    all.push(...r);
    status.push({ name: sample.name, ok: true, count: r.length, fallback: true });
  }
  const jobs = dedupe(all).filter(j => j.title && j.url && !rejectReason(j, filters, terms));
  return { query, jobs, status, total: all.length };
}

export { SENIORITY_ORDER };
