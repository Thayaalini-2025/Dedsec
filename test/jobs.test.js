import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.JSC_STORE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jsc-')), 'store.json');
const { parseSalary, htmlToText, detectSeniority, detectWorkMode } = await import('../server/jobs/normalize.js');
const { remotive, arbeitnow, jobicy, sample } = await import('../server/jobs/sources.js');
const { searchJobs, rejectReason, deriveQuery } = await import('../server/jobs/search.js');
const { createApp } = await import('../server/app.js');

// Fixtures follow each API's documented response shape.
const fakeFetch = map => async url => {
  const key = Object.keys(map).find(k => url.includes(k));
  if (!key) throw new Error('no network');
  const body = map[key];
  if (body instanceof Error) throw body;
  return { ok: true, json: async () => body };
};
const REMOTIVE = { jobs: [{ id: 7, url: 'https://remotive.com/j/7', title: 'Senior Data Analyst', company_name: 'Acme', category: 'Data', tags: ['sql'], publication_date: '2026-11-30T00:00:00', candidate_required_location: 'Canada', salary: '$90k - $110k', description: '<p>Own <b>SQL</b> reporting.</p><ul><li>Dashboards</li></ul>' }] };
const ARBEIT = { data: [{ slug: 'a-1', company_name: 'Beta GmbH', title: 'Data Analyst (m/w/d)', description: '<p>Analyse data.</p>', remote: true, url: 'https://arbeitnow.com/a-1', tags: ['analytics'], location: 'Berlin', created_at: 1764460800 }] };
const JOBICY = { jobs: [{ id: 167782, url: 'https://jobicy.com/jobs/167782-business-analyst', jobTitle: 'Business Analyst', companyName: 'Gamma', jobGeo: 'Canada', jobIndustry: ['Data'], jobType: ['Full-Time'], jobLevel: 'Mid', pubDate: '2026-11-29T10:00:00+00:00', jobDescription: '<p>Hybrid-friendly remote role.</p>' }] };

test('parseSalary handles common formats and ignores nonsense', () => {
  assert.deepEqual(parseSalary('$105–125k'), { min: 105000, max: 125000, text: '$105–125k' });
  assert.deepEqual(parseSalary('$90,000 - $110,000'), { min: 90000, max: 110000, text: '$90,000 - $110,000' });
  assert.equal(parseSalary('$40 - $55 per hour'), null);
  assert.equal(parseSalary(''), null);
});

test('html is converted to readable text', () => {
  assert.equal(htmlToText('<p>Own <b>SQL</b> &amp; Python.</p><ul><li>One</li></ul>'), 'Own SQL & Python.\n\n• One');
});

test('seniority and work mode detection', () => {
  assert.equal(detectSeniority('Senior Analyst'), 'senior');
  assert.equal(detectSeniority('Data Analyst'), 'mid');
  assert.equal(detectSeniority('Team Lead, Data'), 'lead');
  assert.equal(detectWorkMode('Calgary (Hybrid)'), 'hybrid');
  assert.equal(detectWorkMode('Remote, Canada'), 'remote');
  assert.equal(detectWorkMode('Calgary'), 'unknown');
});

test('each adapter maps its API shape to the common job shape', async () => {
  const [r] = await remotive.fetch({ query: 'analyst' }, fakeFetch({ 'remotive.com': REMOTIVE }));
  assert.equal(r.id, 'remotive:7');
  assert.equal(r.workMode, 'remote');
  assert.equal(r.salary.min, 90000);
  assert.match(r.description, /• Dashboards/);
  const [a] = await arbeitnow.fetch({}, fakeFetch({ arbeitnow: ARBEIT }));
  assert.equal(a.workMode, 'remote');
  assert.equal(a.postedAt.slice(0, 4), '2025');
  const [m] = await jobicy.fetch({}, fakeFetch({ jobicy: JOBICY }));
  assert.equal(m.company, 'Gamma');
  assert.equal(m.workMode, 'remote');
  assert.equal(m.location, 'Canada');
  assert.deepEqual(m.tags, ['Data', 'Full-Time']);
  assert.match(m.url, /jobicy\.com/);
  assert.ok((await sample.fetch()).length >= 8);
});

test('filters reject on the right grounds and keep unlisted salaries', async () => {
  const jobs = await sample.fetch();
  const by = id => jobs.find(j => j.id === `sample:${id}`);
  assert.equal(rejectReason(by('maple-1'), {}, ['analyst']), 'not relevant');
  assert.equal(rejectReason(by('nw-1'), { workModes: ['hybrid'] }), 'work mode');
  assert.equal(rejectReason(by('foothills-1'), { location: 'Vancouver' }), 'location');
  assert.equal(rejectReason(by('nw-1'), { location: 'Vancouver' }), null); // remote ignores location
  assert.equal(rejectReason(by('pine-1'), { salaryMin: 90000 }), 'salary');
  assert.equal(rejectReason(by('cedar-1'), { salaryMin: 90000 }), null); // salary not listed
  assert.equal(rejectReason(by('nw-1'), { seniority: ['junior'] }), 'seniority');
  assert.equal(rejectReason(by('cedar-1'), { industry: 'healthcare' }), null);
  assert.equal(rejectReason(by('nw-1'), { industry: 'healthcare' }), 'industry');
  assert.equal(rejectReason(by('nw-1'), { skills: ['dbt'] }), null);
  assert.equal(rejectReason(by('orbit-1'), { skills: ['dbt'] }), 'skills');
});

test('query is derived from the latest job title without seniority words', () => {
  assert.equal(deriveQuery({ experience: [{ title: 'Senior Product Analyst' }] }), 'Product Analyst');
  assert.equal(deriveQuery({ experience: [] }, { keywords: 'data' }), 'data');
});

test('one failing source does not break the search; duplicates are merged', async () => {
  const fetchFn = fakeFetch({ 'remotive.com': REMOTIVE, arbeitnow: new Error('HTTP 503'), jobicy: JOBICY });
  const out = await searchJobs({ experience: [{ title: 'Analyst' }] }, {}, { fetchFn, sources: [remotive, arbeitnow, jobicy] });
  const st = Object.fromEntries(out.status.map(s => [s.name, s]));
  assert.equal(st.Arbeitnow.ok, false);
  assert.equal(st.Remotive.ok, true);
  assert.ok(out.jobs.some(j => j.source === 'remotive'));
  assert.ok(out.jobs.some(j => j.source === 'jobicy'));
  assert.ok(out.jobs.every(j => j.url));
  assert.equal(new Set(out.jobs.map(j => `${j.company}${j.title}`)).size, out.jobs.length);
});

test('real searches leave out the fictional sample feed unless SAMPLE_JOBS=on', async () => {
  const fetchFn = fakeFetch({ 'remotive.com': REMOTIVE });
  const profile = { experience: [{ title: 'Analyst' }] };
  const names = out => out.status.map(s => s.name);
  try {
    delete process.env.SAMPLE_JOBS;
    const real = await searchJobs(profile, {}, { fetchFn, sources: [remotive] });
    assert.deepEqual(names(real), ['Remotive']);
    assert.ok(real.jobs.every(j => j.source !== 'sample'));
    process.env.SAMPLE_JOBS = 'on';
    assert.deepEqual(names(await searchJobs(profile, {}, { fetchFn, sources: [remotive] })), ['Remotive', 'Sample feed']);
  } finally { delete process.env.SAMPLE_JOBS; }
});

test('sample jobs never mix into live results; they only fill in when live fails', async () => {
  const profile = { experience: [{ title: 'Analyst' }] };
  // a live source answered -> no samples, even if that source returned few jobs
  const live = await searchJobs(profile, {}, { fetchFn: fakeFetch({ 'remotive.com': REMOTIVE }), sources: [remotive] });
  assert.ok(live.jobs.length > 0);
  assert.ok(live.jobs.every(j => j.source !== 'sample'));
  // every live source failed -> sample feed steps in
  const dead = await searchJobs(profile, {}, { fetchFn: fakeFetch({ 'remotive.com': new Error('HTTP 500') }), sources: [remotive] });
  assert.ok(dead.jobs.some(j => j.source === 'sample'));
  assert.ok(dead.status.some(s => s.name === 'Sample feed' && s.fallback));
  // live sources returned zero jobs -> still no samples (a quiet market is not a failure)
  const empty = await searchJobs(profile, {}, { fetchFn: fakeFetch({ 'remotive.com': { jobs: [] } }), sources: [remotive] });
  assert.ok(empty.jobs.every(j => j.source !== 'sample'));
  // no sources configured at all -> sample-only demo mode (no network needed)
  const demo = await searchJobs(profile, {}, { fetchFn: async () => { throw new Error('no network'); }, sources: [] });
  assert.ok(demo.jobs.some(j => j.source === 'sample'));
});

test('search API requires a profile, saves filters and keeps Interested jobs', async () => {
  const s = createApp({ searchOptions: { sources: [] } }).listen(0);
  const base = `http://localhost:${s.address().port}/api`;
  const post = (p, b, m = 'POST') => fetch(base + p, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
  try {
    assert.equal((await post('/search')).status, 409);
    await post('/profile/sample');
    const f = await (await post('/filters', { workModes: ['remote', 'bogus'], salaryMin: '90000', skills: ['SQL', ' '] }, 'PUT')).json();
    assert.deepEqual(f.filters.workModes, ['remote']);
    assert.equal(f.filters.salaryMin, 90000);
    const res = await (await post('/search')).json();
    assert.ok(res.jobs.length > 0);
    assert.ok(res.jobs.every(j => j.workMode === 'remote'));
    assert.equal(res.status[0].name, 'Sample feed');
  } finally { s.close(); }
});
