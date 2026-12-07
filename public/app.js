import { $, $$, refreshSummary } from './lib.js';
import * as views from './views.js';

const titles = { workspace: 'Workspace', dashboard: 'Dashboard', profile: 'Profile', shortlist: 'Shortlist', review: 'Review queue', apps: 'Applications', alerts: 'Alerts', learned: 'What I’ve learned' };

// opts are passed to the view, e.g. go('shortlist', { autoSearch: true })
export async function go(v, opts = {}) {
  $$('.view').forEach(e => e.classList.toggle('on', e.id === v));
  $$('.nav').forEach(b => b.setAttribute('aria-current', b.dataset.v === v));
  $('#title').textContent = titles[v];
  history.replaceState(null, '', '#' + v);
  await views[v]($('#' + v), { go, ...opts });
  refreshSummary();
}
$$('.nav').forEach(b => b.onclick = () => go(b.dataset.v));

$('#theme').onclick = () => {
  const r = document.documentElement;
  const dark = r.dataset.theme === 'dark' || (!r.dataset.theme && matchMedia('(prefers-color-scheme:dark)').matches);
  r.dataset.theme = dark ? 'light' : 'dark';
  $('#theme').textContent = dark ? 'Dark mode' : 'Light mode';
};

const start = location.hash.slice(1);
go(start in titles ? start : 'workspace');
