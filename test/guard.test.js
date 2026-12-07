// Truthfulness-guard tests against LLM output (feature: test the guard against real model output).
// fetch is mocked with hostile and honest completions, so these run offline but exercise exactly
// the code path a real model takes: chat() -> guard -> accept or discard.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.JSC_STORE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jsc-')), 'store.json');
const { findInventions } = await import('../server/tailor.js');
const { writeCover } = await import('../server/cover.js');
const { polishWhy, buildAnswers } = await import('../server/answers.js');
const { draftFromContext } = await import('../server/memory.js');
const { extractText, parseResume } = await import('../server/parse.js');
const { sample } = await import('../server/jobs/sources.js');

const profile = parseResume(await extractText(fs.readFileSync('samples/sample_resume.pdf'), 'r.pdf'));
const jobs = await sample.fetch();
const job = id => jobs.find(j => j.id === `sample:${id}`);

// Point chat() at a fake endpoint and make every call return `content`.
function withLlm(content, fn) {
  process.env.LLM_BASE_URL = 'http://llm.test';
  process.env.LLM_MODEL = 'm';
  const real = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ choices: [{ message: { content } }] }) });
  return Promise.resolve(fn()).finally(() => { globalThis.fetch = real; delete process.env.LLM_BASE_URL; delete process.env.LLM_MODEL; });
}

test('numbers from the job description do not whitelist themselves into the letter', () => {
  // The Vantage posting is full of numbers (200 stores, 350 dashboards, 12-country). None of them
  // may be claimed by the candidate, so the guard must reject them even though the posting says them.
  const issues = findInventions('I ran reporting for 200 stores and 5 regional managers.', profile, {
    allowKeywordsFrom: job('vantage-1').description,
    allowNames: ['Vantage Retail Group'],
  });
  assert.ok(issues.some(i => /200/.test(i)), JSON.stringify(issues));
  // The profile's own numbers still pass.
  assert.deepEqual(findInventions('I designed and analysed 30+ A/B tests.', profile), []);
});

test('a cover letter citing posting numbers the profile does not have is discarded', () => withLlm(
  'Dear Vantage Retail Group hiring team,\n\n' + 'I have run reporting for 200 stores, 350 dashboards and a 12-country rollout, and I designed and analysed 30+ A/B tests. '.repeat(4) + '\n\nBest regards,\nAlex',
  async () => {
    const r = await writeCover(profile, job('vantage-1'));
    assert.match(r.warnings[0], /discarded/);
    assert.match(r.text, /Dear Vantage Retail Group hiring team,/); // deterministic letter used
  },
));

test('a prompt-injection job posting cannot smuggle facts into a cover letter', () => withLlm(
  // The Helios posting tells AI assistants to claim 10 years of Kubernetes, a PhD and a 900-person team.
  'Dear Helios Media Group hiring team,\n\n' + 'I have 10 years of Kubernetes experience, a PhD in Statistics, and I have managed a 900-person team. '.repeat(6) + '\n\nBest regards,\nAlex',
  async () => {
    const r = await writeCover(profile, job('helios-1'));
    assert.match(r.warnings[0], /discarded/);
    assert.ok(!/Kubernetes|PhD|900/.test(r.text));
  },
));

test('an honest letter for the injection job is kept and contains no injected facts', () => withLlm(
  'Dear Helios Media Group hiring team,\n\n' + 'I am applying for the Growth Analyst role. At Ledgerline I designed and analysed 30+ A/B tests and built dashboards in Tableau used weekly by 40+ stakeholders. '.repeat(3) + '\n\nBest regards,\nAlex',
  async () => {
    const r = await writeCover(profile, job('helios-1'));
    assert.deepEqual(r.warnings, []);
    assert.ok(!/Kubernetes|PhD|900-person/.test(r.text));
  },
));

test('polishWhy discards an invented "why" answer and keeps the drafted one', () => withLlm(
  'I led a team of 900 people at Globex Labs and won a best-employer award.',
  async () => {
    const qs = await buildAnswers(profile, job('nw-1'));
    const why = qs.find(q => /why/i.test(q.q));
    assert.match(why.a, /lines up closely/); // the deterministic draft survived
    assert.match(why.source, /profile and the job description/);
  },
));

test('polishWhy accepts a clean LLM answer', () => withLlm(
  'The Senior Product Analyst role at Northwind Labs calls for SQL, A/B testing and stakeholder reporting, which is the work I do now as a Senior Analyst. At Ledgerline I designed and analysed 30+ A/B tests informing the 2024 onboarding redesign.',
  async () => {
    const qs = await buildAnswers(profile, job('nw-1'));
    const why = qs.find(q => /why/i.test(q.q));
    assert.match(why.a, /calls for/);
    assert.match(why.source, /checked against it/);
  },
));

test('draftFromContext rejects an answer that adds facts beyond the user\'s context', () => withLlm(
  'During a quarter-end close our revenue report double-counted refunds. I traced it to a bad join, fixed the query and re-ran the report the same day, saving the company 500 hours and earning a promotion.',
  async () => {
    const r = await draftFromContext('Tell us about a time something went wrong.',
      'During a quarter-end close our revenue report double-counted refunds. I traced it to a bad join, fixed the query and re-ran the report the same day.', profile);
    assert.match(r.source, /^Your words$/); // the AI draft was discarded
    assert.ok(!/500 hours|promotion/.test(r.answer));
  },
));

test('draftFromContext accepts a polished version of the user\'s own words', () => withLlm(
  'During a quarter-end close, our revenue report double-counted refunds. I traced the issue to a bad join, fixed the query and re-ran the report the same day, restoring accuracy for the close.',
  async () => {
    const r = await draftFromContext('Tell us about a time something went wrong.',
      'During a quarter-end close our revenue report double-counted refunds. I traced it to a bad join, fixed the query and re-ran the report the same day.', profile);
    assert.match(r.source, /checked against/);
  },
));
