// The paid AI reviews that had no limit have a daily allowance per trainee (functions/_ai-quota.js):
//   - the Intake folder's automatic review (/api/intake-files { action: 'review' }): INTAKE_REVIEW_DAILY_LIMIT a day; past
//     it a 429 { code: 'DAILY_LIMIT' } that says when they're back, Claude isn't asked, and the file stays as it was;
//     only reviews that go to Claude count; another trainee has their own; a trainer isn't counted; a new day starts afresh;
//   - the Doc Hub review a case save starts (/api/case-repository): CASE_REVIEW_DAILY_LIMIT a day; past it the case's
//     review says so instead of asking Claude.
// The real endpoints run on node:sqlite standing in for D1; Claude is answered by the test.
// Usage: node .github/scripts/ai-daily-limit.mjs   (from the repository root; Node 22.13+ for node:sqlite)
import path from 'path';
import { pathToFileURL } from 'url';
import { DatabaseSync } from 'node:sqlite';

const ROOT = process.cwd();
const imp = (f) => import(pathToFileURL(path.join(ROOT, f)).href);
const utils = await imp('functions/_utils.js');
const intake = await imp('functions/api/intake-files.js');
const repo = await imp('functions/api/case-repository.js');

const failures = [];
const check = (ok, msg) => { if (!ok) failures.push(msg); };

// D1's API over node:sqlite
function d1(db) {
    const stmt = (sql, args = []) => ({
        bind: (...a) => stmt(sql, a),
        async run() { const r = db.prepare(sql).run(...args); return { success: true, meta: { changes: r.changes } }; },
        async first() { const r = db.prepare(sql).get(...args); return r === undefined ? null : { ...r }; },
        async all() { return { results: db.prepare(sql).all(...args).map(r => ({ ...r })) }; }
    });
    return { prepare: (sql) => stmt(sql), async batch(list) { const out = []; for (const s of list) out.push(await s.run()); return out; } };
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
    INSERT INTO users (username, user_type, status, first_name, last_name, training_start_date) VALUES
        ('amy', 'Trainee', 'Approved', 'Amy', 'Trainee', '2026-01-05'), ('bo', 'Trainee', 'Approved', 'Bo', 'Trainee', '2026-01-05'), ('boss', 'Admin', 'Approved', 'Big', 'Boss', NULL);`);

// Claude, answered here: every review is counted
let claude = 0;
const review = { score: 4, summary: 'Usable.', missing: [], redFlags: [], followUps: [], strengths: ['Clear'], concerns: [] };
globalThis.fetch = async (url) => {
    if (!/api\.anthropic\.com/.test(String(url))) throw new Error('unexpected fetch ' + url);
    claude++;
    return new Response(JSON.stringify({ content: [{ type: 'text', text: JSON.stringify(Object.assign({ writingQualityScore: 4, writingQualitySummary: 'ok', consistencyIssues: [] }, review)) }], stop_reason: 'end_turn' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
};
const r2 = { get: async () => ({ arrayBuffer: async () => new TextEncoder().encode('%PDF-1.4 test').buffer }), head: async () => null };
const env = { DB: d1(sql), SESSION_SECRET: 'ci', ANTHROPIC_API_KEY: 'test-key', DOCUMENTS: r2, INTAKE_REVIEW_DAILY_LIMIT: '2', CASE_REVIEW_DAILY_LIMIT: '1' };
const tok = async (u, t = 'Trainee') => 'lsh_session=' + encodeURIComponent(await utils.createSessionToken({ username: u, fullName: u, batchId: 'B1', userType: t }, env.SESSION_SECRET));
const alive = (u) => sql.prepare(`INSERT INTO heartbeats (username, last_seen) VALUES (?, datetime('now')) ON CONFLICT(username) DO UPDATE SET last_seen = datetime('now')`).run(u);
const call = async (mod, method, url, body, user = 'amy', type = 'Trainee', waitUntil = () => {}) => {
    alive(user);
    const r = await mod['onRequest' + method]({ request: new Request('https://cms.test' + url, { method: method.toUpperCase(), headers: { cookie: await tok(user, type), 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }), env, waitUntil });
    return { status: r.status, body: await r.json() };
};

// ---- the Intake folder's review ----
const content = { clientName: 'Rita Ramos', dateOfLoss: '2026-11-02', phone: '404-555-0100', whatHappened: 'Rear-ended at a light.' };
const saved = await call(intake, 'Post', '/api/intake-files', { action: 'save', content, clientName: 'Rita Ramos' });
check(saved.body.success && saved.body.file && saved.body.file.id, `saving an intake failed: ${JSON.stringify(saved)}`);
const id = saved.body.file.id;
const rv = (user = 'amy', type = 'Trainee', fileId = id) => call(intake, 'Post', '/api/intake-files', { action: 'review', id: fileId }, user, type);
let a = await rv(), b = await rv();
check(a.status === 200 && b.status === 200 && a.body.file.aiStatus === 'complete' && claude === 2, `the first two reviews of the day didn't run: ${JSON.stringify({ a: a.status, b: b.status, claude })}`);
const before = sql.prepare(`SELECT ai_status, ai_review, ai_reviewed_at FROM intake_files WHERE id = ?`).get(id);
let c = await rv();
check(c.status === 429 && c.body.code === 'DAILY_LIMIT' && /today's 2 automatic intake reviews/.test(c.body.error) && /tomorrow/.test(c.body.error) && c.body.file && c.body.file.id === id,
    `a third review in a day (limit 2) wasn't refused with a clear message: ${JSON.stringify(c)}`);
check(claude === 2, `Claude was asked for a review past the daily limit (${claude} reviews)`);
const after = sql.prepare(`SELECT ai_status, ai_review, ai_reviewed_at FROM intake_files WHERE id = ?`).get(id);
check(JSON.stringify(after) === JSON.stringify(before), `a refused review changed the file: ${JSON.stringify({ before, after })}`);
// a trainer reviewing it isn't counted; another trainee has their own allowance
c = await rv('boss', 'Admin');
check(c.status === 200 && claude === 3, `a trainer's review was refused: ${JSON.stringify(c.body.error)}`);
const bos = await call(intake, 'Post', '/api/intake-files', { action: 'save', content, clientName: 'Rita Ramos' }, 'bo');
c = await rv('bo', 'Trainee', bos.body.file.id);
check(c.status === 200 && claude === 4, `another trainee was refused because of amy's reviews: ${JSON.stringify(c.body)}`);
// only reviews that go to Claude count: not set up, nothing is used
const noKey = env.ANTHROPIC_API_KEY; delete env.ANTHROPIC_API_KEY;
c = await call(intake, 'Post', '/api/intake-files', { action: 'review', id: bos.body.file.id }, 'bo');
check(c.status === 200 && c.body.file.aiStatus === 'not-configured', `a review with no key set up was refused or counted: ${JSON.stringify(c.body)}`);
env.ANTHROPIC_API_KEY = noKey;
c = await rv('bo', 'Trainee', bos.body.file.id);
check(c.status === 200, `bo's second real review was refused although the unconfigured one shouldn't count: ${JSON.stringify(c.body)}`);
// a new day starts afresh
try { sql.exec(`UPDATE ai_daily_use SET day = date('now', '-1 day')`); } catch (e) { check(false, 'there is no daily counter (ai_daily_use)'); }
c = await rv();
check(c.status === 200 && c.body.file.aiStatus === 'complete', `the next day's review was refused: ${JSON.stringify(c.body)}`);

// ---- the Doc Hub review a case save starts ----
const pending = [];
const wait = (p) => pending.push(p);
const doc = (n) => ({ html: { docs: `<div data-r2-key="documents/${n}" data-r2-mime="application/pdf">Police report ${n}</div>` }, inputs: [], sels: [], keyed: {} });
const save = async (body) => { const r = await call(repo, 'Post', '/api/case-repository', body, 'amy', 'Trainee', wait); await Promise.all(pending.splice(0)); return r; };
const first = await save({ content: doc(1), clientName: 'Rita Ramos', phase: 'Intake', isDraft: false, finalize: true, typeCode: 'MVA' });
const reviewRow = () => sql.prepare(`SELECT ai_review_status, ai_review FROM case_reviews WHERE case_repository_id = ?`).get(first.body.id);
const claudeBefore = claude;
check(first.body.success && reviewRow().ai_review_status === 'complete', `the first Doc Hub review of the day didn't run: ${JSON.stringify({ first, row: reviewRow() })}`);
await save({ id: first.body.id, content: doc(2), clientName: 'Rita Ramos', phase: 'Intake' });
const row = reviewRow();
check(claude === claudeBefore && row.ai_review_status === 'skipped' && /today's 1 automatic Doc Hub reviews/.test(JSON.parse(row.ai_review).reason || ''),
    `a Doc Hub review past the daily limit (1) wasn't refused with a clear message: ${JSON.stringify({ claude: claude - claudeBefore, row })}`);

console.log('Checked the daily allowance on the Intake folder\'s review and the Doc Hub review.');
if (failures.length) { console.log(`\n${failures.length} failure(s):`); failures.forEach((f, i) => console.log(`${i + 1}. ${f}`)); process.exit(1); }
console.log('Daily AI review limits test passed.');
