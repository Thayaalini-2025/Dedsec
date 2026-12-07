// Job sources. Public APIs only, no scraping. Check each source's terms before shipping:
//  - Remotive:  https://github.com/remotive-com/remote-jobs-api  (attribute + link back; data is delayed, don't poll often)
//  - Arbeitnow: https://www.arbeitnow.com/api/job-board-api       (free, no key, link back to the posting)
//  - Jobicy:    https://jobi.cy/apidocs                           (free, no key; credit Jobicy with a link and keep job buttons pointing at the original posting)
// The Muse used to be a source too, but its public API was shut down in Nov 2026 (403/404 on /api/public/*).
// Every adapter takes an injected `fetch` so it can be tested without a network.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeJob } from './normalize.js';

const TIMEOUT = 8000;
async function getJson(fetchFn, url) {
  const r = await fetchFn(url, { signal: AbortSignal.timeout(TIMEOUT), headers: { Accept: 'application/json', 'User-Agent': 'job-search-command-center' } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

export const remotive = {
  name: 'Remotive',
  async fetch(q, fetchFn) {
    const url = `https://remotive.com/api/remote-jobs?limit=50${q.query ? `&search=${encodeURIComponent(q.query)}` : ''}`;
    const d = await getJson(fetchFn, url);
    return (d.jobs || []).map(j => makeJob({
      source: 'remotive', sourceId: j.id, title: j.title, company: j.company_name,
      location: j.candidate_required_location ? `Remote, ${j.candidate_required_location}` : 'Remote',
      workMode: 'remote', salaryText: j.salary, description: j.description, url: j.url,
      postedAt: j.publication_date, tags: [j.category, ...(j.tags || [])].filter(Boolean),
    }));
  },
};

export const arbeitnow = {
  name: 'Arbeitnow',
  async fetch(_q, fetchFn) {
    const d = await getJson(fetchFn, 'https://www.arbeitnow.com/api/job-board-api');
    return (d.data || []).map(j => makeJob({
      source: 'arbeitnow', sourceId: j.slug, title: j.title, company: j.company_name,
      location: j.remote ? `Remote, ${j.location || ''}`.replace(/, $/, '') : j.location,
      workMode: j.remote ? 'remote' : undefined, description: j.description, url: j.url,
      postedAt: j.created_at ? new Date(j.created_at * 1000).toISOString() : null, tags: j.tags || [],
    }));
  },
};

export const jobicy = {
  name: 'Jobicy',
  async fetch(q, fetchFn) {
    const url = `https://jobicy.com/api/v2/remote-jobs?count=50${q.query ? `&tag=${encodeURIComponent(q.query)}` : ''}`;
    const d = await getJson(fetchFn, url);
    return (d.jobs || []).map(j => makeJob({
      source: 'jobicy', sourceId: j.id, title: j.jobTitle, company: j.companyName,
      location: j.jobGeo || 'Remote', workMode: 'remote',
      description: j.jobDescription, url: j.url,
      postedAt: j.pubDate, tags: [...(j.jobIndustry || []), ...(j.jobType || [])].filter(Boolean),
    }));
  },
};

// Bundled offline feed: fictional postings so the app is fully demoable without a network.
export const sample = {
  name: 'Sample feed',
  async fetch() {
    const f = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'samples', 'sample_jobs.json');
    return JSON.parse(fs.readFileSync(f, 'utf8')).map(j => makeJob({ source: 'sample', sourceId: j.id, ...j }));
  },
};

export const LIVE = [remotive, arbeitnow, jobicy];
export const ALL = { remotive, arbeitnow, jobicy, sample };
