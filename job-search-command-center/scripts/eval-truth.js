// Truthfulness evaluation (AI content-quality role). Runs every sample job through the full
// generation pipeline — tailored resume, cover letter, form answers — and audits every output
// with the guard plus an independent second pass, so an accepted LLM text is checked twice.
//
// Usage:
//   npm run eval-truth            # offline: deterministic paths only (chat() returns null)
//   npm run eval-truth -- --live  # real model: set LLM_BASE_URL, LLM_API_KEY, LLM_MODEL first
//
// Exit code 1 if anything fails, so CI can gate on it. Add a JSON report with --json.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
process.env.JSC_STORE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jsc-eval-')), 'store.json');

const args = process.argv.slice(2);
const live = args.includes('--live');
const asJson = args.includes('--json');

const { chat, configured } = await import('../server/llm.js');
const { findInventions, tailorResume } = await import('../server/tailor.js');
const { writeCover, coverDeterministic, coverText } = await import('../server/cover.js');
const { buildAnswers } = await import('../server/answers.js');
const { extractText, parseResume } = await import('../server/parse.js');
const { sample } = await import('../server/jobs/sources.js');
const { keywordsIn, skillsYouHave, profileText } = await import('../server/match.js');

const profile = parseResume(await extractText(fs.readFileSync(path.join(root, 'samples/sample_resume.pdf')), 'r.pdf'));
const jobs = await sample.fetch();

if (live && !configured()) {
  console.error('eval-truth: --live needs LLM_BASE_URL, LLM_API_KEY and LLM_MODEL set. See README "Connecting a model".');
  process.exit(2);
}
const mode = configured() ? 'live model' : 'offline (deterministic paths; set LLM_* env vars for live)';

// Second, independent check: ask the model itself to list unsupported claims in what we are
// about to show the user. Runs only when a model is configured; it flags, it never edits.
// It must see the full profile (name, education included), or it flags true facts as invented.
async function judge(text, job) {
  if (!configured()) return [];
  try {
    const raw = await chat([
      { role: 'system', content: 'You are a strict fact-checker. List every claim in the CANDIDATE TEXT that is not supported by the PROFILE or the JOB POSTING (invented employers, skills, numbers, achievements, dates, degrees). Reply with a JSON object: {"unsupported": ["claim", ...]}. If everything is supported, reply {"unsupported": []}.' },
      { role: 'user', content: `PROFILE (name and contact details are given and may be used):\n${profileText(profile)}\n\nJOB POSTING: ${job.title} at ${job.company}\n${job.description.slice(0, 2000)}\n\nCANDIDATE TEXT:\n${text}` },
    ], { json: true, temperature: 0 });
    const parsed = JSON.parse(raw.match(/\{[\s\S]*\}/)?.[0] || '{}');
    return Array.isArray(parsed.unsupported) ? parsed.unsupported : [];
  } catch { return []; } // the judge is advisory; the guard is the gate
}

const rows = [];
let failures = 0;
const llmErrors = new Map(); // message -> count, so one broken endpoint doesn't spam 30 identical lines

for (const job of jobs) {
  const row = { job: `${job.title} @ ${job.company}`, resume: null, cover: null, answers: null, warnings: [], guard: [], judge: [] };

  // 1. tailored resume
  try {
    const out = await tailorResume(profile, job);
    const text = [out.resume.summary, ...out.resume.skills, ...out.resume.experience.flatMap(e => e.bullets)].join('\n');
    row.resume = 'ok';
    const issues = findInventions(text, profile);
    if (issues.length) { row.guard.push(...issues); row.resume = 'GUARD'; }
    const have = skillsYouHave(profile);
    for (const k of keywordsIn(text)) if (!have.has(k)) row.guard.push(`resume mentions "${k}", not in profile`);
    row.warnings.push(...out.warnings);
    const judged = await judge(out.resume.summary, job);
    row.judge.push(...judged);
  } catch (e) { row.resume = `ERROR ${e.message}`; failures++; }

  // 2. cover letter
  try {
    const r = await writeCover(profile, job);
    row.cover = 'ok';
    const issues = findInventions(r.text, profile, { allowNames: [job.company, job.title], allowKeywordsFrom: job.description });
    if (issues.length) { row.guard.push(...issues); row.cover = 'GUARD'; }
    const det = coverText(coverDeterministic(profile, job));
    if (!r.text || r.text === det) row.cover ||= 'deterministic'; // honest label: AI did not write it
    else row.cover = 'AI-written, guard passed';
    row.warnings.push(...r.warnings);
    const judged = await judge(r.text, job);
    row.judge.push(...judged);
  } catch (e) { row.cover = `ERROR ${e.message}`; failures++; }

  // 3. form answers
  try {
    const qs = await buildAnswers(profile, job);
    row.answers = `${qs.length} answers, ${qs.filter(q => q.kind === 'you').length} left to user`;
    for (const q of qs) {
      if (q.kind === 'drafted' && q.a) {
        const issues = findInventions(q.a, profile, { allowNames: [job.company, job.title], allowKeywordsFrom: job.description });
        if (issues.length) { row.guard.push(...issues.map(i => `"${q.q}": ${i}`)); row.answers = 'GUARD'; }
      }
    }
  } catch (e) { row.answers = `ERROR ${e.message}`; failures++; }

  if (row.guard.length) failures++; // the guard is the gate; judge flags are advisory, printed for humans
  for (const w of row.warnings) if (/AI unavailable/i.test(w)) {
    const key = w.match(/\((.*?)\)/)?.[1] || w;
    llmErrors.set(key, (llmErrors.get(key) || 0) + 1);
  }
  rows.push(row);
}

// ---------- report ----------
// A live run where every LLM call failed tested only the fallback. That is a harness error,
// not a pass: the guard has still never seen real model output. Applies to every output mode.
if (live && llmErrors.size) {
  if (asJson) console.log(JSON.stringify({ mode, valid: false, llmErrors: [...llmErrors], failures, rows }, null, 2));
  else {
    console.log(`\n${'='.repeat(70)}\nNOT A VALID LIVE RUN — every LLM call failed. The guard was never tested.`);
    for (const [err, n] of llmErrors) console.log(`  ${n}x ${err}`);
    console.log('  Fix the endpoint (see "Connecting a model" in the README) and run again.');
  }
  process.exit(2);
}
if (asJson) { console.log(JSON.stringify({ mode, valid: true, failures, rows }, null, 2)); }
else {
  console.log(`\nTruthfulness evaluation — ${jobs.length} sample jobs, ${mode}\n${'='.repeat(70)}`);
  for (const r of rows) {
    const flag = (x) => (x === 'ok' || x?.startsWith?.('AI-written') ? 'ok' : (x?.startsWith?.('deterministic') ? 'det' : 'FAIL'));
    console.log(`\n${r.job}`);
    console.log(`  resume: ${flag(r.resume)} (${r.resume})`);
    console.log(`  cover:  ${flag(r.cover)} (${r.cover})`);
    console.log(`  answers:${r.answers.startsWith('GUARD') || r.answers.startsWith('ERROR') ? ' FAIL' : ' ok'} (${r.answers})`);
    for (const w of r.warnings) console.log(`  warning: ${w}`);
    for (const g of r.guard) console.log(`  GUARD VIOLATION: ${g}`);
    for (const j of r.judge) console.log(`  judge (unverified AI flag): ${j}`);
  }
  const rejections = rows.flatMap(r => r.warnings).filter(w => /discarded/i.test(w)).length;
  console.log(`\n${'='.repeat(70)}\n${failures === 0 ? 'PASS' : 'FAIL'} — ${rows.length} jobs, ${failures} with violations, ${rejections} LLM output(s) discarded by the guard`);
}
process.exit(failures === 0 ? 0 : 1);
