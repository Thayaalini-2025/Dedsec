// Scheduled searches and new-match alerts (feature 3). The user picks an interval,
// the server runs the same search on a timer, and anything never seen before lands here.
import { $, $$, esc, toast, api, refreshSummary } from '../lib.js';

const hours = h => (h < 24 ? `${h} hours` : h === 24 ? 'a day' : h === 168 ? 'a week' : `${h / 24} days`);
const fmt = iso => iso ? new Date(iso).toLocaleString('en-CA', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : 'never';

function scheduleCard(s, intervals) {
  const when = s.lastResult ? `${fmt(s.lastResult.at)} — ${s.lastResult.newCount} new of ${s.lastResult.total} found` : 'no check has run yet';
  const sources = s.lastResult?.sources?.length
    ? s.lastResult.sources.map(x => x.ok ? `${x.name}: ${x.count}` : `${x.name}: unavailable`).join(' · ')
    : '';
  return `<div class="pane">
    <h4>Scheduled search</h4>
    <div class="filters">
      <button class="chip${s.enabled ? ' on' : ''}" id="al-on" aria-pressed="${s.enabled}">${s.enabled ? 'On' : 'Off'}</button>
      <select id="al-int" aria-label="How often to search">
        ${intervals.map(h => `<option value="${h}"${h === s.intervalHours ? ' selected' : ''}>Every ${hours(h)}</option>`).join('')}
      </select>
      <button class="btn" id="al-now">Check now</button>
    </div>
    <p class="meta" style="margin:10px 0 0">Last check: ${esc(when)}${sources ? ` · ${esc(sources)}` : ''}</p>
    <p class="hint" style="margin:6px 0 0">While on, the app repeats your search roughly every ${hours(s.intervalHours)} and lists jobs it has never shown you before below. Nothing is submitted for you — the alert list is only postings to look at.</p>
  </div>`;
}

function alertList(alerts) {
  if (!alerts.length) return '<div class="pane"><b>No alerts yet.</b><p class="meta" style="margin:4px 0 0">Turn the schedule on (or press Check now) and new matches will collect here.</p></div>';
  return `<div class="cards" style="max-width:none">${alerts.map(a => `
    <article class="job" data-id="${esc(a.jobId)}">
      <div class="score" data-s="${a.score ?? '–'}" style="--s:${a.score ?? 0}" title="Match score"></div>
      <div><h3>${esc(a.title)}</h3><div class="meta">${esc(a.company)}</div>
        ${a.reason ? `<p class="meta" style="margin:6px 0 0">Why ${a.score}: ${esc(a.reason)}</p>` : ''}
        <p class="meta" style="margin:6px 0 0">Found ${esc(fmt(a.foundAt))}${a.seen ? '' : ' · <b>new</b>'} ·
          <a href="${esc(a.url)}" target="_blank" rel="noopener noreferrer">View posting</a></p></div>
      <div class="act"><a class="btn yes" href="#shortlist">Shortlist</a></div>
    </article>`).join('')}</div>`;
}

export async function alerts(el) {
  const { schedule, intervals, alerts: list, unseen } = await api('/alerts');
  el.innerHTML = `<div class="cards">
    ${scheduleCard(schedule, intervals)}
    <div class="filters" style="margin:4px 0 0">
      <button class="btn${unseen ? ' primary' : ''}" id="al-seen" ${list.length ? '' : 'disabled'}>Mark all seen${unseen ? ` (${unseen})` : ''}</button>
    </div>
    ${alertList(list)}
  </div>`;

  $('#al-on').onclick = async () => {
    try {
      const { schedule: s } = await api('/alerts/schedule', { method: 'PUT', json: { enabled: !schedule.enabled } });
      toast(s.enabled ? `Scheduled search on — checking every ${hours(s.intervalHours)}.` : 'Scheduled search off.');
      refreshSummary();
      alerts(el);
    } catch (e) { toast(e.message); }
  };
  $('#al-int').onchange = async () => {
    try {
      await api('/alerts/schedule', { method: 'PUT', json: { intervalHours: Number($('#al-int').value) } });
      toast('Schedule updated.');
      alerts(el);
    } catch (e) { toast(e.message); }
  };
  $('#al-now').onclick = async () => {
    const b = $('#al-now');
    b.disabled = true; b.textContent = 'Checking…';
    try {
      const r = await api('/alerts/check', { method: 'POST' });
      toast(`${r.newCount} new match${r.newCount === 1 ? '' : 'es'} of ${r.total} found.`);
      refreshSummary();
      alerts(el);
    } catch (e) { toast(e.message); b.disabled = false; b.textContent = 'Check now'; }
  };
  $('#al-seen').onclick = async () => {
    await api('/alerts/seen', { method: 'POST' });
    refreshSummary();
    alerts(el);
  };
  $$('a[href="#shortlist"]').forEach(a => a.onclick = e => { e.preventDefault(); import('../app.js').then(m => m.go('shortlist')); });
}
