import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.JSC_STORE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jsc-')), 'store.json');
const { parseQuestions, greenhouseRef, fetchGreenhouseQuestions, draftFormAnswer } = await import('../server/formquestions.js');
const { extractText, parseResume } = await import('../server/parse.js');
const { sample } = await import('../server/jobs/sources.js');
const { createApp } = await import('../server/app.js');

const profile = parseResume(await extractText(fs.readFileSync('samples/sample_resume.pdf'), 'r.pdf'));
const job = (await sample.fetch()).find(j => j.id === 'sample:nw-1');
const emptyMemory = { qa: [], stories: [], styleRules: [], notes: [] };

// Runs fn with a fake AI model; `reply` returns the model's text for each call. Counts the calls.
async function withModel(reply, fn) {
  process.env.LLM_BASE_URL = 'http://llm.test';
  process.env.LLM_MODEL = 'm';
  const realFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, opts) => {
    if (!String(url).startsWith('http://llm.test')) return realFetch(url, opts);
    const body = JSON.parse(opts.body);
    calls.push(body);
    return { ok: true, json: async () => ({ choices: [{ message: { content: reply(body) } }] }) };
  };
  try { return await fn(calls); } finally { globalThis.fetch = realFetch; delete process.env.LLM_BASE_URL; delete process.env.LLM_MODEL; }
}

test('pasted questions: numbering, bullets, "required" and duplicates are cleaned; contact fields skipped', () => {
  const qs = parseQuestions(`1. Why are you interested in this role? *
  - Describe a project you are proud of (required)
  • Email
  Why are you interested in this role?

  a) What does good stakeholder reporting look like to you?`);
  assert.deepEqual(qs.map(q => q.q), [
    'Why are you interested in this role?',
    'Describe a project you are proud of',
    'What does good stakeholder reporting look like to you?',
  ]);
});

test('Greenhouse links are recognised in their common forms; other sites are not', () => {
  assert.deepEqual(greenhouseRef('https://job-boards.greenhouse.io/gitlab/jobs/8771512002'), { board: 'gitlab', id: '8771512002' });
  assert.deepEqual(greenhouseRef('https://boards.greenhouse.io/acme/jobs/42?gh_src=x'), { board: 'acme', id: '42' });
  assert.deepEqual(greenhouseRef('https://boards.greenhouse.io/embed/job_app?for=acme&token=42'), { board: 'acme', id: '42' });
  assert.equal(greenhouseRef('https://jobs.lever.co/acme/123'), null);
});

test('Greenhouse form questions are read from the public API, without contact fields', async () => {
  const fake = async url => {
    assert.match(url, /boards-api\.greenhouse\.io\/v1\/boards\/acme\/jobs\/42\?questions=true/);
    return { ok: true, json: async () => ({ title: 'Data Analyst', questions: [
      { label: 'First Name', required: true, fields: [{ type: 'input_text' }] },
      { label: 'Resume/CV', required: true, fields: [{ type: 'input_file' }] },
      { label: 'Why do you want to join Acme?', required: true, fields: [{ type: 'textarea' }] },
      { label: 'Will you require visa sponsorship?', required: true, fields: [{ type: 'multi_value_single_select', values: [{ label: 'Yes', value: 1 }, { label: 'No', value: 0 }] }] },
    ] }) };
  };
  const out = await fetchGreenhouseQuestions('https://job-boards.greenhouse.io/acme/jobs/42', fake);
  assert.equal(out.title, 'Data Analyst');
  assert.deepEqual(out.questions, [
    { q: 'Why do you want to join Acme?', required: true, options: [] },
    { q: 'Will you require visa sponsorship?', required: true, options: ['Yes', 'No'] },
  ]);
  await assert.rejects(() => fetchGreenhouseQuestions('https://example.com/apply'), /Only Greenhouse/);
});

test('sensitive questions and personal facts are left to the user, and never sent to the model', async () => {
  await withModel(() => 'No.', async calls => {
    const ctx = { profile, job, memory: emptyMemory };
    const visa = await draftFormAnswer({ q: 'Will you now or in the future require sponsorship for a visa?', options: ['Yes', 'No'] }, ctx);
    assert.equal(visa.kind, 'you');
    assert.equal(visa.a, '');
    assert.match(visa.note, /Options on the form: Yes \/ No/);
    const before = await draftFormAnswer({ q: 'Have you previously worked at or consulted for Northwind?' }, ctx);
    assert.equal(before.kind, 'you');
    for (const q of ["What's the name you'd prefer us to use throughout the interview process?",
      'Please let us know if there are any adjustments we can make to assist you during the hiring process.']) {
      assert.equal((await draftFormAnswer({ q }, ctx)).kind, 'you', q);
    }
    const sin = await draftFormAnswer({ q: 'What is your date of birth?' }, ctx);
    assert.match(sin.note, /Sensitive/);
    assert.equal(calls.length, 0);
  });
});

test('the model drafts real form questions, but an answer with invented facts is thrown out', async () => {
  const ctx = { profile, job, memory: emptyMemory };
  const good = await withModel(() => 'I built Tableau dashboards used weekly by 40+ stakeholders, so I know how to keep reporting clear.', () =>
    draftFormAnswer({ q: 'What does good stakeholder reporting look like to you?' }, ctx));
  assert.equal(good.kind, 'drafted');
  assert.match(good.a, /Tableau dashboards/);
  const invented = await withModel(() => 'At Globex Labs I cut reporting time by 75% using dbt.', () =>
    draftFormAnswer({ q: 'Describe a project you are proud of.' }, ctx));
  assert.equal(invented.kind, 'story'); // asks the user for real context instead
  assert.equal(invented.a, '');
  const unsure = await withModel(() => 'NEEDS_CONTEXT', () => draftFormAnswer({ q: 'Tell us about a conflict with a coworker.' }, ctx));
  assert.equal(unsure.kind, 'story');
});

test('a saved answer is reused before asking the model', async () => {
  const memory = { ...emptyMemory, qa: [{ id: 'qa1', q: 'Describe a project you are proud of.', a: 'My own saved answer.', from: 'Acme', at: '2026-12-01T00:00:00Z' }] };
  await withModel(() => 'model text', async calls => {
    const a = await draftFormAnswer({ q: 'Describe a project you are proud of' }, { profile, job, memory });
    assert.equal(a.kind, 'memory');
    assert.equal(a.a, 'My own saved answer.');
    assert.equal(calls.length, 0);
  });
});

test('without a model, "why" and "about you" questions still get a drafted answer from the profile', async () => {
  const ctx = { profile, job, memory: emptyMemory };
  assert.equal((await draftFormAnswer({ q: 'Why are you interested in this role?' }, ctx)).kind, 'drafted');
  assert.equal((await draftFormAnswer({ q: 'Please introduce yourself.' }, ctx)).kind, 'drafted');
  assert.equal((await draftFormAnswer({ q: 'Describe a project you are proud of.' }, ctx)).kind, 'story');
});

test('questions API: importing a form replaces untouched starters, keeps edits, and questions can be removed', async () => {
  const s = createApp({ searchOptions: { sources: [] } }).listen(0);
  const base = `http://localhost:${s.address().port}/api`;
  const call = async (p, b, m = 'POST') => { const r = await fetch(base + p, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, body: await r.json() }; };
  try {
    await call('/profile/sample');
    await call('/search');
    const { body: { draftId } } = await call(`/jobs/${encodeURIComponent('sample:nw-1')}/decision`, { decision: 'interested' }, 'PUT');
    const start = (await call(`/drafts/${draftId}`, null, 'GET')).body.answers;
    assert.equal(start.length, 5);
    await call(`/drafts/${draftId}/answers/${start[1].id}`, { a: 'Edited by me.' }, 'PUT'); // "Tell us about yourself." is now the user's own

    const r = await call(`/drafts/${draftId}/questions`, { text: 'Why are you interested in this role?\nWill you require visa sponsorship?\nDescribe a project you are proud of.' });
    assert.equal(r.status, 200);
    assert.equal(r.body.added, 3);
    assert.deepEqual(r.body.answers.map(a => a.q), ['Tell us about yourself.', 'Why are you interested in this role?', 'Will you require visa sponsorship?', 'Describe a project you are proud of.']);
    assert.equal(r.body.answers.find(a => /visa/.test(a.q)).kind, 'you');

    const again = await call(`/drafts/${draftId}/questions`, { text: 'Why are you interested in this role?' });
    assert.equal(again.body.added, 0); // no duplicates

    const rm = await call(`/drafts/${draftId}/answers/${r.body.answers[3].id}`, null, 'DELETE');
    assert.equal(rm.body.answers.length, 3);
    assert.equal((await call(`/drafts/${draftId}/questions`, { url: 'https://jobs.lever.co/acme/1' })).status, 400);
    assert.equal((await call(`/drafts/${draftId}/questions`, { text: '\n  \n' })).status, 400);

    // after approval the real form is opened from the application sheet, so questions can still be added
    await call(`/drafts/${draftId}/approve`, {});
    assert.equal((await call(`/drafts/${draftId}/questions`, { text: 'Another question here?' })).body.added, 1);
  } finally { s.close(); }
});
