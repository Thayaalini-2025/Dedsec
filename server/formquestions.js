// Questions from the real application form (feature 7 + 8). The user brings the form's questions in one of
// two ways: the application link (Greenhouse job boards publish each job's form through a public API), or
// the questions copied from any form and pasted, one per line. Each question then gets a drafted answer:
// from memory first, then from the AI (checked against the profile like everything else), and otherwise
// it asks the user once for context. Sensitive questions and personal facts are always left to the user.
import { chat, GROUND_RULES, configured } from './llm.js';
import { findInventions } from './tailor.js';
import { findAnswer } from './memory.js';
import { SENSITIVE, STARTER_QUESTIONS, whyHere, aboutMe } from './answers.js';
import { uid } from './store.js';

const MAX_QUESTIONS = 30;

// Facts only the user knows. The tool never guesses these, even with an AI model.
export const PERSONAL = /\b(?:sponsor\w*|visas?|work permit|authori[sz]\w*|citizen\w*|right to work|eligib\w*|previously (?:worked|been employed|applied|consulted)|worked (?:at|for) .{0,40}before|employment agreements?|non-?compete|post-employment|restrict\w*|notice period|start date|available to start|when can you start|salary|compensation|pay expectations?|desired pay|username|github|linkedin|portfolio|website|preferred name|name you'?d prefer|prefer(?:red)? to be called|nickname|pronouns?|accommodat\w*|adjustments?|accessib\w*|country of residence|resid\w*|relocat\w*|referr\w*|how did you hear|security clearance|criminal|convicted|background check|age|over 18)\b/i;

// Form fields the application sheet already covers (contact details and documents).
const STANDARD = /^(?:first name|last name|full name|name|email(?: address)?|phone(?: number)?|resume(?:\/cv)?|cv|cover letter|location(?: \(city\))?)\s*\*?$/i;

// Pasted text -> question list. Strips numbering, bullets, "*" and "(required)"; drops blanks and duplicates.
export function parseQuestions(text) {
  const seen = new Set();
  const out = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    const q = line.replace(/^\s*(?:[-*•–]|\d+[.)]|[a-z][.)])\s*/i, '').replace(/\s*\((?:required|optional)\)\s*$/i, '').replace(/\s*\*\s*$/, '').trim();
    const key = q.toLowerCase();
    if (q.length < 5 || STANDARD.test(q) || seen.has(key)) continue;
    seen.add(key);
    out.push({ q: q.slice(0, 500) });
  }
  return out.slice(0, MAX_QUESTIONS);
}

// https://boards.greenhouse.io/acme/jobs/123, https://job-boards.greenhouse.io/acme/jobs/123 (also .eu),
// or the embed form ...greenhouse.io/embed/job_app?for=acme&token=123
export function greenhouseRef(url) {
  const s = String(url || '').trim();
  let m = s.match(/^https?:\/\/(?:job-)?boards(?:\.eu)?\.greenhouse\.io\/([\w-]+)\/jobs\/(\d+)/i);
  if (m) return { board: m[1], id: m[2] };
  m = s.match(/^https?:\/\/(?:job-)?boards(?:\.eu)?\.greenhouse\.io\/embed\/job_app\?(.+)$/i);
  if (m) {
    const p = new URLSearchParams(m[1]);
    if (p.get('for') && /^\d+$/.test(p.get('token') || '')) return { board: p.get('for'), id: p.get('token') };
  }
  return null;
}

// Greenhouse's public Job Board API lists the form's questions. Demographic and compliance sections are
// separate in the API and are deliberately not read (sensitive by design).
export async function fetchGreenhouseQuestions(url, fetchFn = fetch) {
  const ref = greenhouseRef(url);
  if (!ref) throw Object.assign(new Error('Only Greenhouse application links can be read automatically for now. Copy the questions from the form and paste them instead.'), { status: 400 });
  let r;
  try { r = await fetchFn(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(ref.board)}/jobs/${ref.id}?questions=true`, { signal: AbortSignal.timeout(10000), headers: { Accept: 'application/json' } }); }
  catch { throw Object.assign(new Error('Could not reach Greenhouse right now. Try again, or paste the questions instead.'), { status: 502 }); }
  if (!r.ok) throw Object.assign(new Error(`Could not read that Greenhouse form (HTTP ${r.status}). Check the link, or paste the questions instead.`), { status: 502 });
  const d = await r.json();
  const out = [];
  for (const q of d.questions || []) {
    const label = String(q.label || '').trim();
    if (!label || STANDARD.test(label)) continue;
    const options = (q.fields || []).flatMap(f => (f.values || []).map(v => String(v.label ?? v.value ?? '').trim())).filter(Boolean);
    out.push({ q: label.slice(0, 500), required: Boolean(q.required), options: options.slice(0, 20) });
  }
  return { title: d.title || '', questions: out.slice(0, MAX_QUESTIONS) };
}

// Everything the AI may draw on: the profile plus what the user has told the tool before.
function material(profile, memory) {
  const roles = (profile.experience || []).map(e => `${e.title}, ${e.company} (${e.start}–${e.end}): ${(e.bullets || []).join(' ')}`).join('\n');
  const stories = (memory?.stories || []).map(s => `- ${s.title}: ${s.text}`).join('\n');
  const answers = (memory?.qa || []).map(x => `- Q: ${x.q}\n  A: ${x.a}`).join('\n');
  return {
    prompt: `PROFILE:\n${profile.summary || ''}\n${roles}\nSkills: ${(profile.skills || []).join(', ')}\nEducation: ${(profile.education || []).join('; ')}${stories ? `\n\nSAVED STORIES (the candidate's own words):\n${stories}` : ''}${answers ? `\n\nPAST ANSWERS (the candidate's own words):\n${answers}` : ''}`,
    ownWords: `${stories}\n${answers}`,
  };
}

const base = (q, extra = {}) => ({ id: uid('q'), q: q.q, a: '', kind: 'story', source: null, edited: false, fromForm: true, ...(q.required ? { required: true } : {}), ...(q.options?.length ? { options: q.options } : {}), ...extra });

// One question -> one answer item, in order of trust: refuse, leave to the user, memory, AI, template, ask.
export async function draftFormAnswer(q, { profile, job, memory }) {
  // Short option lists (Yes / No) help; a list of every country does not.
  const choose = !q.options?.length ? '' : q.options.length <= 8 ? ` Options on the form: ${q.options.join(' / ')}.` : ' Pick from the list on the form.';
  if (SENSITIVE.test(q.q)) return base(q, { kind: 'you', note: 'Sensitive question. The tool will not answer or store this; fill it in yourself on the form.' });
  if (PERSONAL.test(q.q)) return base(q, { kind: 'you', note: `A personal fact only you can answer; the tool won't guess.${choose}` });
  const hit = findAnswer(q.q, memory);
  if (hit) return base(q, { a: hit.a, kind: 'memory', source: hit.source, memoryId: hit.memoryId });
  if (configured()) {
    try {
      const m = material(profile, memory);
      const raw = await chat([
        { role: 'system', content: `${GROUND_RULES}\nAnswer one question from a job application form, in first person, in the candidate's voice. Use ONLY the PROFILE, SAVED STORIES and PAST ANSWERS. Keep it to 2-4 sentences, or just the option text when options are given. If the material does not contain what is needed to answer truthfully (for example a specific personal experience, a preference or a fact about the candidate that is not written there), reply with exactly NEEDS_CONTEXT.` },
        { role: 'user', content: `${m.prompt}\n\nJOB: ${job.title} at ${job.company}\n${String(job.description || '').slice(0, 1500)}\n\nQUESTION: ${q.q}${choose}` },
      ]);
      const text = String(raw || '').trim();
      if (text && !/NEEDS_CONTEXT/i.test(text) && !findInventions(text, profile, { allowText: m.ownWords, allowNames: [job.company, job.title] }).length) {
        return base(q, { a: text, kind: 'drafted', source: 'Drafted by the AI from your profile and past answers, checked against them' });
      }
    } catch { /* fall through to the safe paths */ }
  }
  if (/why .*(?:work|join|interested|apply)|interest(?:s|ed)? you (?:in|about) (?:this|the|our)/i.test(q.q)) return base(q, { a: whyHere(profile, job), kind: 'drafted', source: 'Drafted from your profile and the job description' });
  if (/tell us about yourself|introduce yourself|describe yourself/i.test(q.q)) return base(q, { a: aboutMe(profile), kind: 'drafted', source: 'Drafted from your summary and latest role' });
  if (q.options?.length) return base(q, { kind: 'you', note: `Choose on the form.${choose}` });
  return base(q); // kind 'story': the review screen asks for a sentence of real context, once
}

// Small worker pool so a 15-question form doesn't fire 15 model calls at once.
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i]); }
  }));
  return out;
}

// Adds the form's questions to a draft. When a whole form is imported (replaceStarters), the built-in
// starter questions are dropped unless the user already edited them, since the real questions replace them.
export async function importQuestions(draft, questions, ctx, { replaceStarters = false } = {}) {
  const isStarter = a => a.starter || STARTER_QUESTIONS.has(a.q); // older drafts have no flag
  const keep = (draft.answers || []).filter(a => !replaceStarters || a.fromForm || a.edited || !isStarter(a));
  const have = new Set(keep.map(a => a.q.toLowerCase()));
  const fresh = questions.filter(q => !have.has(q.q.toLowerCase()));
  const items = await mapLimit(fresh, 4, q => draftFormAnswer(q, ctx));
  draft.answers = [...keep, ...items];
  return items;
}
