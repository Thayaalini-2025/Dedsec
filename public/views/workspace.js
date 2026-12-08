// Workspace: every application you have started, in one place. Left: the queue. Right: the selected
// application with its real links, what is ready and what is left for you. Real data only: drafts come
// from jobs you marked Interested, and approved ones from the Applications tracker. Nothing is submitted
// from here; you press Submit yourself on the employer's site.
import { esc, api } from '../lib.js';
import { openDraft } from './review.js';

const FOLLOW_UP_DAYS = 7;
const CLOSED = ['Offer', 'Rejected'];
const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'review', label: 'In review' },
  { key: 'approved', label: 'Approved' },
  { key: 'follow', label: 'Follow up' },
];
const state = { filter: 'all', selected: null };

// One queue item per draft that is not cancelled, joined with its tracker entry once approved.
function buildItems(drafts, applications) {
  const byDraft = new Map(applications.map(a => [a.draftId, a]));
  return drafts.filter(d => d.status !== 'cancelled').map(d => {
    const app = byDraft.get(d.id) || null;
    let group = 'review';
    if (d.status === 'approved') group = app && !app.reply && !CLOSED.includes(app.stage) && app.daysIdle >= FOLLOW_UP_DAYS ? 'follow' : 'approved';
    return { ...d, app, group };
  }).sort((a, b) => (b.app?.appliedAt || b.createdAt).localeCompare(a.app?.appliedAt || a.createdAt));
}

const fmt = iso => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const pill = it => {
  if (it.group === 'review') return '<span class="pill draft">In review</span>';
  if (it.group === 'follow') return '<span class="pill follow">Follow up</span>';
  return `<span class="pill ready">${esc(it.app?.stage || 'Approved')}</span>`;
};
const when = it => it.app
  ? `Applied ${fmt(it.app.appliedAt)} · ${it.app.daysIdle} day${it.app.daysIdle === 1 ? '' : 's'} idle${it.app.reply ? ' · reply in' : ''}`
  : `Started ${fmt(it.createdAt)} · ${it.versions} version${it.versions === 1 ? '' : 's'}`;

function queue(items) {
  const shown = state.filter === 'all' ? items : items.filter(i => i.group === state.filter);
  if (!shown.length) return '<p class="ws-empty">Nothing in this list right now.</p>';
  return `<div class="ws-list">${shown.map(it => `
    <button class="ws-item" data-id="${esc(it.id)}" aria-current="${it.id === state.selected}">
      <span class="t">${esc(it.title || 'Untitled role')}</span>
      <span class="m">${esc(it.company || '')}</span>
      <span class="fr">${pill(it)}<span class="m">${esc(when(it))}</span></span>
    </button>`).join('')}</div>`;
}

function panel(it, d) {
  const answers = d.answers || [];
  const drafted = answers.filter(a => a.a && a.a.trim()).length;
  const yours = answers.filter(a => !(a.a && a.a.trim())).map(a => a.q);
  const check = (ok, text) => `<span><span class="ck${ok ? '' : ' no'}">${ok ? '✓' : '!'}</span>${esc(text)}</span>`;
  const checks = [
    check(true, `Tailored resume ready (version ${d.version.n})`),
    check(true, 'Cover letter ready'),
    check(yours.length === 0, `${drafted} of ${answers.length} form answers drafted${yours.length ? ` · left for you: ${yours.join(' · ')}` : ''}`),
    it.app ? check(true, `Approved and logged on ${fmt(it.app.appliedAt)}`) : check(false, 'Not approved yet'),
  ];
  if (it.app) checks.push(check(it.app.reply, it.app.reply ? 'Reply received' : `No reply yet${it.group === 'follow' ? ` after ${it.app.daysIdle} days. Consider a short follow-up.` : ''}`));
  const job = d.job || {};
  const links = [
    job.url && `<a href="${esc(job.url)}" target="_blank" rel="noopener noreferrer">View posting</a>`,
    it.app?.applicationUrl && `<a href="${esc(it.app.applicationUrl)}" target="_blank" rel="noopener noreferrer">Open application page</a>`,
  ].filter(Boolean).join(' · ');
  const warn = (d.version.warnings || []).map(w => `<p class="ws-note">${esc(w)}</p>`).join('');
  return `<div class="ws-panel">
    <div class="ws-head">
      <div><h3>${esc(job.title || it.title || '')}</h3><p class="sub">${esc([job.company || it.company, job.location].filter(Boolean).join(' · '))}</p>
        ${links ? `<p class="sub" style="margin-top:6px">${links}</p>` : ''}</div>
      ${pill(it)}
    </div>
    <div class="checks-ws">${checks.join('')}</div>
    ${it.app?.notes ? `<p class="ws-note">Your note: ${esc(it.app.notes)}</p>` : ''}
    ${warn}
    <div class="ws-actions">
      ${it.app
        ? `<button class="btn primary" data-act="sheet">Open application sheet</button><button class="btn" data-act="apps">Update stage</button>`
        : `<button class="btn primary" data-act="review">Review and approve</button>`}
    </div>
    <p class="ws-note">Nothing is sent from here. You submit on the employer's site yourself.</p>
  </div>`;
}

export async function workspace(el, ctx = {}) {
  const [{ profile }, { drafts }, { applications }] = await Promise.all([api('/profile'), api('/drafts'), api('/applications')]);
  const items = buildItems(drafts, applications);
  if (!items.length) {
    el.innerHTML = `<div class="pane"><b>No applications yet.</b>
      <p class="meta" style="margin:4px 0 0">${profile ? 'Mark a job Interested in the Shortlist and its tailored application appears here.' : 'Upload your resume first, then search for jobs.'}</p>
      <button class="btn primary" id="ws-start" style="margin-top:12px">${profile ? 'Go to Shortlist' : 'Go to Profile'}</button></div>`;
    el.querySelector('#ws-start').onclick = () => ctx.go(profile ? 'shortlist' : 'profile');
    return;
  }
  const visible = state.filter === 'all' ? items : items.filter(i => i.group === state.filter);
  if (!visible.some(i => i.id === state.selected)) state.selected = visible[0]?.id || null;
  const sel = items.find(i => i.id === state.selected);
  let right = '<div class="ws-panel"><p class="ws-empty">Select an application.</p></div>';
  if (sel) {
    try { right = panel(sel, await api(`/drafts/${encodeURIComponent(sel.id)}`)); }
    catch (e) { right = `<div class="ws-panel"><p class="ws-empty">${esc(e.message)}</p></div>`; }
  }
  const count = k => k === 'all' ? items.length : items.filter(i => i.group === k).length;
  el.innerHTML = `<div class="ws">
    <div class="ws-queue">
      <div class="filters" style="margin-bottom:16px">${FILTERS.map(f =>
        `<button class="chip${state.filter === f.key ? ' on' : ''}" data-f="${f.key}">${esc(f.label)} · ${count(f.key)}</button>`).join('')}</div>
      ${queue(items)}
    </div>
    <div class="ws-detail">${right}</div>
  </div>`;

  const q = s => [...el.querySelectorAll(s)];
  q('[data-f]').forEach(b => b.onclick = () => { state.filter = b.dataset.f; workspace(el, ctx); });
  q('.ws-item').forEach(b => b.onclick = () => { state.selected = b.dataset.id; workspace(el, ctx); });
  q('[data-act]').forEach(b => b.onclick = () => {
    if (b.dataset.act === 'apps') return ctx.go('apps');
    openDraft(state.selected); // the Review page shows the draft, or the application sheet once approved
    ctx.go('review');
  });
}
