import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.JSC_STORE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jsc-')), 'store.json');
const { runAlertCheck, isDue, INTERVALS, defaultSchedule } = await import('../server/alerts.js');
const { dashboardStats } = await import('../server/routes/dashboard.js');
const { get, reset, runWithSession, newSessionId } = await import('../server/store.js');
const { createApp } = await import('../server/app.js');

// A fake source so no network is needed; shaped like the entries in server/jobs/sources.js.
const JOB = { id: 'remotive:9001', source: 'remotive', title: 'Senior Product Analyst', company: 'Alert Co',
  url: 'https://example.com/jobs/alert-co', location: 'Remote', workMode: 'remote', seniority: 'senior',
  postedAt: '2026-12-01', salary: null, tags: ['analytics'], summary: 'Analyse data.', description: 'Own SQL dashboards and stakeholder reporting.' };
const fakeSource = { name: 'Fake', fetch: async () => [JOB] };
const options = { sources: [fakeSource], withSample: false };

test('isDue needs the schedule on, a profile and an elapsed interval', () => {
  const db = { profile: { experience: [{ title: 'Analyst' }] }, schedule: defaultSchedule() };
  assert.equal(isDue(db), false); // off
  db.schedule.enabled = true;
  assert.equal(isDue(db), true); // never ran
  db.schedule.lastRunAt = new Date(Date.now() - 3600000).toISOString();
  assert.equal(isDue(db), false); // interval not elapsed
  db.schedule.lastRunAt = new Date(Date.now() - 25 * 3600000).toISOString();
  assert.equal(isDue(db), true);
  db.profile = null;
  assert.equal(isDue(db), false); // nothing to search with
});

test('alerts API: schedule on/off, check creates alerts only for unseen jobs, mark seen', async () => {
  reset();
  const s = createApp({ searchOptions: options }).listen(0);
  const base = `http://localhost:${s.address().port}/api`;
  const call = async (p, b, m = 'POST') => { const r = await fetch(base + p, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, body: await r.json().catch(() => ({})) }; };
  try {
    await call('/profile/sample');
    // invalid interval is refused
    assert.equal((await call('/alerts/schedule', { intervalHours: 7 }, 'PUT')).status, 400);
    assert.deepEqual((await call('/alerts/schedule', { intervalHours: 24, enabled: true }, 'PUT')).body.schedule,
      { enabled: true, intervalHours: 24, lastRunAt: null, lastResult: null });

    const first = await call('/alerts/check', null);
    assert.equal(first.status, 200);
    assert.equal(first.body.newCount, 1);
    assert.equal(first.body.alerts.length, 1);
    assert.equal(first.body.alerts[0].company, 'Alert Co');
    assert.ok(typeof first.body.alerts[0].score === 'number'); // scored like the shortlist

    // second check: same postings, so nothing is new
    const second = await call('/alerts/check', null);
    assert.equal(second.body.newCount, 0);
    assert.equal(second.body.alerts.length, 1);

    assert.equal((await call('/alerts/seen', null)).body.marked, 1);
    assert.equal((await call('/alerts', null, 'GET')).body.unseen, 0);
    assert.deepEqual((await call('/alerts/schedule', { enabled: false }, 'PUT')).body.schedule.enabled, false);
    // the check also refreshed the shortlist, same as a manual search
    assert.ok((await call('/jobs', null, 'GET')).body.jobs.some(j => j.id === JOB.id));
  } finally { s.close(); }
});

test('alert check requires a profile', async () => {
  reset();
  await assert.rejects(() => runAlertCheck(options), /Upload your resume/);
});

test('dashboard numbers: sent, response rate, stage counts, pipeline context', async () => {
  reset();
  const db = get();
  db.applications = [
    { id: 'a1', stage: 'Applied', reply: false, lastActivity: '2026-12-01T00:00:00Z' },
    { id: 'a2', stage: 'Interview 1', reply: true, lastActivity: '2026-11-25T00:00:00Z' },
    { id: 'a3', stage: 'Rejected', reply: true, lastActivity: '2026-11-20T00:00:00Z' },
  ];
  const now = Date.parse('2026-12-04T00:00:00Z');
  const s = dashboardStats(db, now);
  assert.equal(s.applicationsSent, 3);
  assert.equal(s.responses, 2);
  assert.equal(s.responseRate, 67);
  assert.equal(s.interviewing, 1);
  assert.equal(s.rejected, 1);
  assert.equal(s.active, 2);
  assert.equal(s.stageCounts['Interview 1'], 1);
  assert.equal(s.medianDaysIdle, 3); // active apps are 3 and 9 days idle
  assert.equal(s.awaitingReview, 0);
});

test('dashboard API is served', async () => {
  reset();
  const s = createApp({ searchOptions: options }).listen(0);
  try {
    const r = await fetch(`http://localhost:${s.address().port}/api/dashboard`);
    assert.equal(r.status, 200);
    assert.equal((await r.json()).stats.applicationsSent, 0);
  } finally { s.close(); }
});

test('a scheduled run per session: due session gets alerts, and running twice stays quiet', async () => {
  reset();
  const id = newSessionId();
  await runWithSession(id, async () => {
    get().profile = { name: 'T', experience: [{ title: 'Product Analyst', start: '2020', end: 'present', bullets: [] }], skills: [], education: [] };
    const out = await runAlertCheck(options);
    assert.equal(out.newCount, 1);
    const again = await runAlertCheck(options);
    assert.equal(again.newCount, 0); // same posting is now known, so no repeat alert
    assert.ok(get().schedule.lastResult.at);
  });
});

test('the background scheduler runs a due session on its own', async () => {
  const { startScheduler } = await import('../server/app.js');
  const { allSessions } = await import('../server/store.js');
  const id = newSessionId();
  runWithSession(id, () => {
    reset();
    const db = get();
    db.profile = { name: 'T', experience: [{ title: 'Product Analyst', start: '2020', end: 'present', bullets: [] }], skills: [], education: [] };
    db.schedule = { ...defaultSchedule(), enabled: true };
  });
  const sched = startScheduler({ searchOptions: options, intervalMs: 20, dbs: allSessions });
  try {
    for (let i = 0; i < 50 && !allSessions.get(id).schedule.lastRunAt; i++) await new Promise(r => setTimeout(r, 20));
    const db = allSessions.get(id);
    assert.ok(db.schedule.lastRunAt, 'scheduled search never ran');
    assert.equal(db.alerts.length, 1);
  } finally { sched.stop(); }
});

test('offered intervals are the documented set', () => {
  assert.deepEqual(INTERVALS, [6, 12, 24, 48, 168]);
});
