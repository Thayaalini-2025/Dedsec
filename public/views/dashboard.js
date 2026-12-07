// Dashboard (feature 5): applications sent, response rate, stage counts, plus where the
// pipeline stands before submission. Pure arithmetic from /api/dashboard.
import { $, esc, api } from '../lib.js';
import { jobCard } from './shortlist.js';

export async function dashboard(el) {
  const { stats: s } = await api('/dashboard');
  const { applications, stages } = await api('/applications');
  const { jobs } = await api('/jobs');
  const topJobs = jobs.filter(j => j.decision !== 'not_interested' && j.match).slice(0, 3);

  const stat = (n, label) => `<div class="pane"><b>${esc(n)}</b><span class="meta">${esc(label)}</span></div>`;
  const bars = stages.map(st => {
    const n = s.stageCounts[st] || 0;
    const w = s.applicationsSent ? Math.round(100 * n / s.applicationsSent) : 0;
    return `<div class="r"><span class="rl"><b>${esc(st)}</b><span class="m">${n}</span></span>
      <span class="track"><span class="fill${st === 'Rejected' ? ' no' : st === 'Offer' ? ' good' : ''}" style="width:${w}%"></span></span></div>`;
  }).join('');

  el.innerHTML = `<div class="cards">
    <div class="stats">
      ${stat(s.applicationsSent, 'applications sent')}
      ${stat(`${s.responseRate}%`, `got a reply (${s.responses})`)}
      ${stat(s.interviewing, 'in interviews')}
      ${stat(s.offers, 'offers')}
    </div>
    <div class="cards" style="grid-template-columns:1fr 1fr;max-width:none">
      <div class="pane"><h4>Applications by stage</h4>${bars || '<p class="meta">No applications yet.</p>'}
        <p class="hint" style="margin:10px 0 0">${s.active} active · median ${s.medianDaysIdle ?? '–'} days since last activity on active ones.</p></div>
      <div class="pane"><h4>Before submission</h4>
        <div class="stats" style="grid-template-columns:repeat(3,1fr)">
          ${stat(s.shortlistUndecided, 'to review in shortlist')}
          ${stat(s.interested, 'interested')}
          ${stat(s.awaitingReview, 'awaiting review')}
        </div>
        ${s.unseenAlerts ? `<p class="meta" style="margin:10px 0 0"><b>${s.unseenAlerts}</b> new match${s.unseenAlerts === 1 ? '' : 'es'} in your alerts.</p>` : ''}
        <p class="hint" style="margin:10px 0 0">Approved applications move here automatically when you press Approve in the Review queue.</p>
      </div>
    </div>
    ${s.applicationsSent === 0 ? `
      <div class="pane"><b>No applications logged yet.</b><p class="meta" style="margin:4px 0 0">Approve an application in the Review queue and it is tracked here.</p></div>` : ''}
    ${topJobs.length ? `<div class="pane"><h4>Top matches on your shortlist right now</h4></div>
      <div class="cards" style="max-width:none">${topJobs.map(jobCard).join('')}</div>` : ''}
    <div class="filters"><a class="btn" href="/api/applications.csv">Export CSV</a></div>
    <p class="hint">Response rate counts applications where you ticked “reply received”. Stage counts come from the Applications tracker.</p>
  </div>`;
}
