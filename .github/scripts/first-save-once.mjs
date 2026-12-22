// A new case's first save is made once (functions/api/case-repository.js clientKey; app.js newCaseKey): two saves of the
// same new case at once (💾 Save Case pressed while an autosave was on its way, two tabs, a retry) used to make two cases,
// each with its own Case ID. Checks, on the real endpoint over node:sqlite standing in for D1:
//   - two first saves with the same key at once (an autosave draft and Save Case; two Save Cases): one case, one Case ID,
//     final, with the case's content; a later save with that key saves over it;
//   - different keys are different cases; a save with no key (an older page) still makes its case;
//   - two first saves of the same Training Library file at once (keyed by the file, no key from the page): one case;
//   - a saved final case is never put back to a draft, and keeps its Case ID, by a save that crossed with it.
// Usage: node .github/scripts/first-save-once.mjs   (from the repository root; Node 22.13+ for node:sqlite)
import path from 'path';
import { pathToFileURL } from 'url';
import { DatabaseSync } from 'node:sqlite';

const ROOT = process.cwd();
const imp = (f) => import(pathToFileURL(path.join(ROOT, f)).href);
const utils = await imp('functions/_utils.js');
const repo = await imp('functions/api/case-repository.js');

const failures = [];
const check = (ok, msg) => { if (!ok) failures.push(msg); };

// D1's API over node:sqlite. Every call waits a turn first, so two requests really interleave, as on D1.
const tick = () => new Promise(r => setTimeout(r, 0));
function d1(db) {
    const stmt = (sql, args = []) => ({
        bind: (...a) => stmt(sql, a),
        async run() { await tick(); const r = db.prepare(sql).run(...args); return { success: true, meta: { changes: r.changes } }; },
        async first() { await tick(); const r = db.prepare(sql).get(...args); return r === undefined ? null : { ...r }; },
        async all() { await tick(); return { results: db.prepare(sql).all(...args).map(r => ({ ...r })) }; }
    });
    return { prepare: (sql) => stmt(sql) };
}
const sql = new DatabaseSync(':memory:');
sql.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT UNIQUE, user_type TEXT, status TEXT, first_name TEXT, mi TEXT, last_name TEXT, suffix TEXT, training_start_date TEXT);
    CREATE TABLE heartbeats (username TEXT PRIMARY KEY, full_name TEXT, batch_id TEXT, user_type TEXT, current_case TEXT, last_seen TEXT);
    CREATE TABLE case_reviews (id INTEGER PRIMARY KEY AUTOINCREMENT, case_repository_id INTEGER, case_id TEXT, trainee_username TEXT, client_name TEXT, training_day INTEGER,
        automated_findings TEXT, changed_sections TEXT, ai_review TEXT, ai_review_status TEXT, ai_reviewed_at TEXT, created_at TEXT, UNIQUE (case_repository_id, training_day));
    CREATE TABLE case_repository (id INTEGER PRIMARY KEY AUTOINCREMENT, case_id TEXT, client_name TEXT, phase TEXT, is_draft INTEGER, owner_username TEXT, owner_batch_id TEXT,
        submitted_by TEXT, submitted_by_batch TEXT, submitted_at TEXT, content TEXT, med_total TEXT, content_bytes INTEGER, created_at TEXT, updated_at TEXT,
        date_of_loss TEXT, sol_bar TEXT, sol_litigation TEXT, complaint_filed TEXT, discovery_cutoff TEXT, trial_date TEXT);
    CREATE TABLE case_id_counter (id INTEGER PRIMARY KEY, value INTEGER); INSERT INTO case_id_counter VALUES (1, 0);
    CREATE TABLE case_versions (id INTEGER PRIMARY KEY AUTOINCREMENT, case_repository_id INTEGER, case_id TEXT, client_name TEXT, phase TEXT, is_draft INTEGER, content TEXT,
        med_total TEXT, saved_by TEXT, saved_by_batch TEXT, saved_at TEXT);
    INSERT INTO users (username, user_type, status, first_name, last_name) VALUES ('amy', 'Trainee', 'Approved', 'Amy', 'Trainee');`);
const env = { DB: d1(sql), SESSION_SECRET: 'ci' };
const cookie = 'lsh_session=' + encodeURIComponent(await utils.createSessionToken({ username: 'amy', fullName: 'Amy Trainee', batchId: 'B1', userType: 'Trainee' }, env.SESSION_SECRET));
const post = async (body) => {
    sql.prepare(`INSERT INTO heartbeats (username, last_seen) VALUES ('amy', datetime('now')) ON CONFLICT(username) DO UPDATE SET last_seen = datetime('now')`).run();
    const r = await repo.onRequestPost({ request: new Request('https://cms.test/api/case-repository', { method: 'POST', headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), env, waitUntil() {} });
    return { status: r.status, body: await r.json() };
};
const rows = (name) => sql.prepare(`SELECT id, case_id, is_draft, content FROM case_repository WHERE client_name = ? ORDER BY id`).all(name).map(r => ({ ...r }));
const counter = () => sql.prepare(`SELECT value FROM case_id_counter WHERE id = 1`).get().value;
const content = (text) => ({ html: { notes: text }, inputs: [], sels: [], keyed: {} });
const finalSave = (name, key, text = 'final') => post({ content: content(text), clientName: name, phase: 'Intake', isDraft: false, finalize: true, typeCode: 'MVA', clientKey: key });
const autosave = (name, key, text = 'auto') => post({ content: content(text), clientName: name, phase: 'Intake', isDraft: true, clientKey: key });

// 1. an autosave on its way and 💾 Save Case of the same new case
let n0 = counter();
let [a, b] = await Promise.all([autosave('Ada Autosave', 'key-ada-0001'), finalSave('Ada Autosave', 'key-ada-0001')]);
let r = rows('Ada Autosave');
check(a.body.success && b.body.success, `a save of the new case failed: ${JSON.stringify({ a, b })}`);
check(r.length === 1, `two saves of one new case at once made ${r.length} cases: ${JSON.stringify(r.map(x => ({ id: x.id, caseId: x.case_id, draft: x.is_draft })))}`);
check(r.length === 1 && r[0].case_id && r[0].is_draft === 0 && b.body.caseId === r[0].case_id && b.body.id === r[0].id && a.body.id === r[0].id,
    `the new case isn't one final case with the Case ID Save Case was told: ${JSON.stringify({ rows: r.map(x => ({ id: x.id, caseId: x.case_id, draft: x.is_draft })), a: a.body, b: b.body })}`);
check(counter() - n0 === 1 || r.length !== 1, `one case used ${counter() - n0} Case IDs`);

// 2. two Save Cases at once (a double press that got past the page, two tabs)
n0 = counter();
[a, b] = await Promise.all([finalSave('Bo Twice', 'key-bo-00002', 'one'), finalSave('Bo Twice', 'key-bo-00002', 'two')]);
r = rows('Bo Twice');
check(r.length === 1 && r[0].case_id && a.body.caseId === r[0].case_id && b.body.caseId === r[0].case_id, `two Save Cases of one new case at once: ${JSON.stringify({ rows: r.map(x => ({ id: x.id, caseId: x.case_id })), a: a.body, b: b.body })}`);
// a later save with the same key (a retry whose first answer was lost) saves over that case
const again = await finalSave('Bo Twice', 'key-bo-00002', 'retried');
r = rows('Bo Twice');
check(r.length === 1 && again.body.id === r[0].id && JSON.parse(r[0].content).html.notes === 'retried', `a retried first save made another case: ${JSON.stringify({ again: again.body, rows: r.length })}`);

// 3. different keys are different cases; no key (an older page) still saves
[a, b] = await Promise.all([finalSave('Cy Two', 'key-cy-00001'), finalSave('Cy Two', 'key-cy-00002')]);
check(rows('Cy Two').length === 2 && a.body.caseId !== b.body.caseId, `two different new cases were made one: ${JSON.stringify({ a: a.body, b: b.body })}`);
a = await finalSave('Di Old Page', undefined);
check(a.body.success && a.body.caseId && rows('Di Old Page').length === 1, `a save with no key failed: ${JSON.stringify(a)}`);
a = await post({ content: content('x'), clientName: 'Ed Bad Key', phase: 'Intake', isDraft: true, clientKey: "x' OR 1=1 --" });
check(a.body.success && rows('Ed Bad Key').length === 1, `a save with an unusable key failed: ${JSON.stringify(a)}`);

// 4. two first saves of the same Training Library file at once (the page sends no key: the file is the key)
const lib = () => post({ content: Object.assign(content('lib'), { trainingLibraryId: 'MC-04' }), clientName: 'Fay Library', phase: 'Intake', isDraft: false, finalize: true, typeCode: 'MVA' });
[a, b] = await Promise.all([lib(), lib()]);
r = rows('Fay Library');
check(r.length === 1 && a.body.id === b.body.id && a.body.caseId === r[0].case_id && b.body.caseId === r[0].case_id, `two first saves of one Training Library file made ${r.length} cases: ${JSON.stringify({ a: a.body, b: b.body })}`);

console.log('Checked a new case\'s first save (Case Repository).');
if (failures.length) { console.log(`\n${failures.length} failure(s):`); failures.forEach((f, i) => console.log(`${i + 1}. ${f}`)); process.exit(1); }
console.log('First save once test passed.');
