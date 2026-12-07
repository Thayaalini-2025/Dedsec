// Deterministic, explainable match scoring. No AI involved, so a score can always be justified.
// A skill counts as "yours" only if it appears somewhere in the profile (skills, titles, bullets, summary).
import { detectSeniority } from './jobs/normalize.js';

// [label, regex]. Labels are what the user sees and what tailoring (feature 4) may insert.
export const VOCAB = [
  ['SQL', /\bsql\b/i], ['Python', /\bpython\b/i], ['R', /\bR\b(?!&)(?=[ ,.;)/]|$)/], ['Tableau', /\btableau\b/i],
  ['Power BI', /\bpower\s?bi\b/i], ['DAX', /\bdax\b/i], ['Excel', /\bexcel\b/i], ['Looker', /\blooker\b/i],
  ['dbt', /\bdbt\b/i], ['Airflow', /\bairflow\b/i], ['Snowflake', /\bsnowflake\b/i], ['BigQuery', /\bbigquery\b/i],
  ['Redshift', /\bredshift\b/i], ['Spark', /\bspark\b/i], ['ETL', /\betl\b|\belt\b/i],
  ['A/B testing', /\ba\/b\s*test(?:s|ing)?\b/i], ['Experimentation', /\bexperiment(?:s|ation|ing)?\b/i],
  ['Stakeholder reporting', /\bstakeholder(?:s)?\b/i], ['Dashboards', /\bdashboard(?:s|ing)?\b/i],
  ['KPI design', /\bkpis?\b/i], ['Data modeling', /\bdata model(?:l)?ing\b|\bdata models\b/i],
  ['Statistics', /\bstatistic(?:s|al)\b/i], ['Machine learning', /\bmachine learning\b|\bml\b/i],
  ['Google Analytics', /\bgoogle analytics\b/i], ['JavaScript', /\bjavascript\b/i], ['TypeScript', /\btypescript\b/i],
  ['React', /\breact\b/i], ['Node.js', /\bnode(?:\.js)?\b/i], ['Java', /\bjava\b(?!script)/i], ['AWS', /\baws\b/i],
  ['Azure', /\bazure\b/i], ['GCP', /\bgcp\b|\bgoogle cloud\b/i], ['Docker', /\bdocker\b/i], ['Git', /\bgit\b/i],
  ['Agile', /\bagile\b|\bscrum\b/i], ['Project management', /\bproject management\b/i],
  ['Product management', /\bproduct management\b/i], ['Team leadership', /\b(?:team )?leadership\b|\blead(?:ing)? a team\b|\bmentor(?:ing)?\b|\bmanag(?:e|ed|ing) (?:a )?(?:team|analysts)\b/i],
  ['Salesforce', /\bsalesforce\b/i], ['HubSpot', /\bhubspot\b/i], ['Jira', /\bjira\b/i],
  ['Forecasting', /\bforecast(?:s|ing)?\b/i], ['Data visualization', /\bdata visuali[sz]ation\b/i],
  ['Healthcare domain', /\bhealthcare\b|\bhealth care\b|\bclinical\b/i],
  // marketing
  ['SEO', /\bseo\b|\bsearch engine optimi[sz]ation\b/i], ['SEM', /\bsem\b|\bpaid search\b/i],
  ['Content marketing', /\bcontent marketing\b|\bcontent strategy\b/i],
  ['Email marketing', /\bemail marketing\b|\bmailchimp\b|\bklaviyo\b/i],
  ['Social media', /\bsocial media\b|\bsocial media management\b/i],
  ['Brand management', /\bbrand management\b|\bbrand strategy\b/i],
  ['Campaign management', /\bcampaign(?:s)?\b/i], ['Market research', /\bmarket research\b/i],
  ['CRM', /\bcrm\b/i],
  // teaching & education
  ['Curriculum development', /\bcurriculum\b/i], ['Lesson planning', /\blesson plans?(?:ning)?\b|\blesson planning\b/i],
  ['Classroom management', /\bclassroom management\b/i], ['Student assessment', /\bassessments?\b|\bgrading\b/i],
  ['Instructional design', /\binstructional design\b|\be-?learning\b/i], ['Tutoring', /\btutor(?:s|ing)?\b/i],
  ['Teaching', /\bteach(?:es|ing|er)?\b|\blectur(?:e|es|ing|er)\b|\bfacilitat(?:e|es|ed|ing|ion)\b/i],
  // healthcare (clinical specifics)
  ['Patient care', /\bpatient care\b|\bpatients?\b/i], ['Nursing', /\bregistered nurse\b|\bnurs(?:e|es|ing)\b/i],
  ['Medical records', /\bmedical records?\b|\behr\b|\bemr\b/i], ['Care coordination', /\bcare coordination\b|\bcare plans?\b/i],
  // operations & logistics
  ['Supply chain', /\bsupply chain\b/i], ['Inventory management', /\binventory\b/i],
  ['Procurement', /\bprocurement\b|\bpurchasing\b/i], ['Logistics', /\blogistics\b|\bwarehousing\b/i],
  ['Process improvement', /\bprocess improvement\b|\bcontinuous improvement\b|\bsix sigma\b|\blean (?:methodology|process|manufacturing|management)\b/i],
  ['Quality assurance', /\bquality assurance\b|\bqa\b/i], ['Vendor management', /\bvendors?\b|\bsuppliers?\b/i],
  ['Operations management', /\boperations management\b|\bp&l\b/i],
  // finance & accounting
  ['Financial analysis', /\bfinancial analys(?:is|t)\b|\bfinancial model(?:l)?ing\b/i],
  ['Accounting', /\baccounting\b|\bbookkeeping\b|\bcpa\b/i], ['Budgeting', /\bbudget(?:s|ing)?\b/i],
  ['Financial reporting', /\bfinancial reporting\b/i],
  ['Accounts payable/receivable', /\baccounts? pay(?:able|ables)\b|\baccounts? receivable\b|\bap\/ar\b/i],
  ['Payroll', /\bpayroll\b/i], ['Reconciliation', /\breconcil(?:iation|ing|ed)\b/i], ['Auditing', /\baudits?(?:ing)?\b/i],
  // sales & customer-facing
  ['Sales', /\bsales\b|\bbusiness development\b/i], ['Account management', /\baccount management\b|\baccount manager\b/i],
  ['Customer success', /\bcustomer success\b|\bcustomer retention\b/i],
  ['Customer service', /\bcustomer service\b|\bclient support\b/i],
  ['Negotiation', /\bnegotiat(?:ion|e|es|ed|ing)\b/i], ['Lead generation', /\bprospect(?:ing|s)?\b|\bcold calls?\b|\blead generation\b/i],
  // hr & recruiting
  ['Recruiting', /\brecruit(?:ing|ment)?\b|\btalent acquisition\b/i], ['Onboarding', /\bonboarding\b/i],
  ['Employee relations', /\bemployee relations\b|\bhr\b/i],
  ['Training delivery', /\btrainings?\b|\btraining\b|\bcoach(?:es|ing|ed)?\b|\bworkshops?\b/i],
  ['Compensation & benefits', /\bcompensation\b|\bbenefits(?: administration)?\b/i],
  // general transferable
  ['Communication', /\bcommunicat(?:ion|es|ing|ed)\b/i], ['Presentation skills', /\bpresent(?:ation|ations|ing|ed)\b|\bpublic speaking\b/i],
  ['Scheduling', /\bschedul(?:ing|e|es|ed)\b/i], ['Documentation', /\bdocumentation\b|\breport writing\b/i],
  ['Microsoft Office', /\bmicrosoft office\b|\bms office\b|\bpowerpoint\b|\bms word\b/i],
  ['Google Workspace', /\bgoogle workspace\b|\bgoogle sheets?\b|\bgoogle docs?\b/i],
  ['Slack', /\bslack\b/i], ['Figma', /\bfigma\b/i], ['Canva', /\bcanva\b/i],
  ['Adobe Creative Suite', /\badobe (?:creative suite|photoshop|illustrator)\b|\bphotoshop\b|\billustrator\b/i]
];

export const profileText = p =>
  [p.summary, ...(p.skills || []), ...(p.education || []),
    ...(p.experience || []).flatMap(e => [e.title, e.company, ...(e.bullets || [])])].join('\n');

export function keywordsIn(text) {
  return VOCAB.filter(([, re]) => re.test(text)).map(([label]) => label);
}

// Having the first skill truthfully covers the second (A/B testing is experimentation).
export const IMPLIES = {
  'A/B testing': ['Experimentation'], 'Power BI': ['Data visualization'], Tableau: ['Data visualization'],
  'Account management': ['CRM'], 'Sales': ['CRM', 'Negotiation'], 'Customer success': ['Customer service'],
  'Recruiting': ['Training delivery'], 'Teaching': ['Lesson planning'], 'Tutoring': ['Teaching'],
  'Supply chain': ['Logistics'], 'Procurement': ['Vendor management'], 'Nursing': ['Patient care'],
};
export function skillsYouHave(p) {
  const have = new Set(keywordsIn(profileText(p)));
  for (const k of [...have]) (IMPLIES[k] || []).forEach(x => have.add(x));
  return have;
}

// Total full years of experience from the dates the resume gave. Gaps and overlaps are ignored.
export function yearsOfExperience(p, now = new Date().getFullYear()) {
  const spans = (p.experience || []).map(e => {
    const s = +String(e.start).match(/(?:19|20)\d{2}/)?.[0];
    const en = /present|current|now/i.test(e.end) ? now : +String(e.end).match(/(?:19|20)\d{2}/)?.[0];
    return s && en && en >= s ? [s, en] : null;
  }).filter(Boolean).sort((a, b) => a[0] - b[0]);
  let total = 0, end = -Infinity;
  for (const [s, e] of spans) { total += Math.max(0, e - Math.max(s, end)); end = Math.max(end, e); }
  return total;
}

const LEVELS = ['junior', 'mid', 'senior', 'lead', 'director'];
const stem = w => (w.length > 5 ? w.slice(0, Math.max(5, w.length - 3)) : w);
const titleWords = t => t.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 2 && !['senior', 'lead', 'junior', 'the', 'and', 'for'].includes(w));

export function scoreJob(job, profile, now) {
  const jobText = `${job.title}\n${job.description}`;
  const have = skillsYouHave(profile);
  const wanted = keywordsIn(jobText);
  const matched = wanted.filter(k => have.has(k));
  const missing = wanted.filter(k => !have.has(k));

  // +0.5 smoothing so a posting with only one or two keywords can't look like a perfect fit
  const skillFit = matched.length / (wanted.length + 0.5);

  const intro = (profile.summary || '').split(/(?<=[.!?])\s+/)[0] || '';
  const mine = new Set([...(profile.experience || []).map(e => e.title || ''), intro].flatMap(titleWords).map(stem));
  const jt = titleWords(job.title).map(stem);
  const titleFit = jt.length ? jt.filter(w => mine.has(w)).length / jt.length : 0;

  const myLevel = detectSeniority(profile.experience?.[0]?.title || '');
  const gap = Math.abs(LEVELS.indexOf(myLevel) - LEVELS.indexOf(job.seniority));
  // applying down a level costs less than stretching up one
  const diff = LEVELS.indexOf(job.seniority) - LEVELS.indexOf(myLevel);
  const levelFit = gap === 0 ? 1 : gap === 1 ? (diff < 0 ? 0.8 : 0.6) : 0.2;

  // read the requirement only from requirement-style phrases, never company intro
  // ("25 years in business" etc.), and ignore implausible numbers
  const yearsMatch = [...job.description.matchAll(/(\d+)\s*\+?\s*(?:years|yrs)/gi)].find(m => {
    const n = +m[1];
    if (n <= 0 || n > 15) return false;
    const context = job.description.slice(Math.max(0, m.index - 50), m.index + m[0].length + 30);
    return /experience|expertise|minimum|\bat least\b|\brequires?\b|\bneeds?\b|must have|preferred/i.test(context);
  });
  const req = yearsMatch ? +yearsMatch[1] : 0;
  const mineYears = yearsOfExperience(profile, now);
  const yearsFit = !req ? 0.7 : mineYears >= req ? 1 : Math.max(0.2, mineYears / req);

  const score = Math.round(100 * (0.45 * skillFit + 0.25 * titleFit + 0.2 * levelFit + 0.1 * yearsFit));

  const bits = [];
  if (wanted.length) bits.push(`${matched.length} of ${wanted.length} keywords found in your profile`);
  if (titleFit >= 0.5) bits.push(`title fits your ${profile.experience?.[0]?.title || 'background'} experience`);
  else if (titleFit === 0) bits.push('title differs from your past roles');
  if (gap === 0) bits.push('seniority matches');
  else if (gap >= 2) bits.push(`seniority differs (${job.seniority})`);
  if (req) bits.push(`asks ${req}+ years, your dates add up to about ${mineYears}`);

  return { score, matched, missing, reason: bits.join('; ') + '.' };
}

export function withMatch(jobs, profile, now) {
  return jobs.map(j => ({ ...j, match: scoreJob(j, profile, now) })).sort((a, b) => b.match.score - a.match.score);
}
