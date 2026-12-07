// Tiny JSON store, one file per visitor. The visitor is identified by a session id (a cookie, set in app.js).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
const file = process.env.JSC_STORE || path.join(dir, 'store.json'); // used when there is no session (tests)
const sessionsDir = path.join(path.dirname(file), 'sessions');

const empty = () => ({
  profile: null,
  filters: {},
  jobs: [],
  decisions: {}, // jobId -> 'interested' | 'not_interested'
  drafts: [], // prepared applications (resume + cover letter + answers, with versions)
  applications: [], // approved + logged
  memory: { stories: [], qa: [], styleRules: [], notes: [] },
  schedule: null, // created on first use by alerts.js (feature 3)
  alerts: [], // new matches found by scheduled searches, newest first
  knownJobIds: [], // every job id any search has returned, so an alert only fires once per posting
});

// Session handling: app.js wraps each request in runWithSession(id, ...), and get()/save() use that id.
const als = new AsyncLocalStorage();
export const runWithSession = (id, fn) => als.run(id, fn);
export const newSessionId = () => randomUUID();
export const validSessionId = s => typeof s === 'string' && /^[a-f0-9-]{36}$/.test(s); // it becomes a filename, so keep it strict
const currentId = () => als.getStore() || null;
const fileFor = id => (id ? path.join(sessionsDir, `${id}.json`) : file);

const dbs = new Map(); // session id -> that visitor's data
export const allSessions = dbs; // read by the scheduler loop in app.js
function load() {
  const id = currentId();
  if (dbs.has(id)) return dbs.get(id);
  let db;
  try { db = { ...empty(), ...JSON.parse(fs.readFileSync(fileFor(id), 'utf8')) }; }
  catch { db = empty(); }
  dbs.set(id, db);
  return db;
}
export const get = () => load();
export function save() {
  const f = fileFor(currentId());
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify(load(), null, 2));
}
export function reset() { dbs.set(currentId(), empty()); save(); }
export const uid = (p = 'id') => `${p}_${Math.random().toString(36).slice(2, 10)}`;