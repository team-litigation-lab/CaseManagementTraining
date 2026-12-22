// Training Library case numbers have two digits or more: MC-01 … MC-99, then MC-100 and on. Some places only took
// MC-\d{2} (a trainee's Notes and Tasks on a file, /api/mock-case-updates; opening a file from a Firm Calendar event;
// check-data) or MC-\d{2,3}, so a file numbered MC-100 (or MC-1000) couldn't be used there. Checks:
//   - no MC number pattern in the site, the Functions or the checks is held to a fixed number of digits;
//   - the endpoints that take a library number take MC-100 and MC-1000 (and still refuse MC-1 and MC-1x):
//     /api/mock-case-updates, /api/case-repository ?library=, /api/mock-case-edits, /api/library-photos ?img=.
// Usage: node .github/scripts/library-ids.mjs   (from the repository root; Node 22.13+ for node:sqlite)
import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';
import { DatabaseSync } from 'node:sqlite';

const ROOT = process.cwd();
const failures = [];
const check = (ok, msg) => { if (!ok) failures.push(msg); };

// 1. no fixed-width MC number pattern: MC-\d{2} or MC-\d{2,3} (any upper bound), MC-\d\d, MC-[0-9]{2}
const FIXED = /MC-(?:\\d|\[0-9\])(?:\{\d+(?:,\d+)?\}|\\d|\[0-9\])/g;
const OK = /MC-(?:\\d|\[0-9\])(?:\{\d+,\}|\+)/;
const files = [];
(function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (e.name === 'node_modules' || e.name === '.git') continue;
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.(js|cjs|mjs|html)$/.test(e.name) && p !== path.join(ROOT, '.github/scripts/library-ids.mjs')) files.push(p);
    }
})(ROOT);
for (const f of files) {
    fs.readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
        for (const m of line.matchAll(FIXED)) {
            const rest = line.slice(m.index);
            if (!OK.test(rest.slice(0, m[0].length + 2))) check(false, `${path.relative(ROOT, f)}:${i + 1}: "${m[0]}" takes only a fixed number of digits (MC-100 and on wouldn't match): use MC-\\d{2,}`);
        }
    });
}

// 2. the endpoints (D1 on node:sqlite)
const imp = (f) => import(pathToFileURL(path.join(ROOT, f)).href);
const utils = await imp('functions/_utils.js');
const updates = await imp('functions/api/mock-case-updates.js');
const repo = await imp('functions/api/case-repository.js');
const edits = await imp('functions/api/mock-case-edits.js');
const photos = await imp('functions/api/library-photos.js');
const mock = (await imp('mock-cases.js')).default;
function d1(db) {
    const stmt = (sql, args = []) => ({
        bind: (...a) => stmt(sql, a),
        async run() { const r = db.prepare(sql).run(...args); return { success: true, meta: { changes: r.changes } }; },
        async first() { const r = db.prepare(sql).get(...args); return r === undefined ? null : { ...r }; },
        async all() { return { results: db.prepare(sql).all(...args).map(r => ({ ...r })) }; }
    });
    return { prepare: (sql) => stmt(sql) };
}
const sql = new DatabaseSync(':memory:');
sql.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT UNIQUE, user_type TEXT, status TEXT, first_name TEXT, mi TEXT, last_name TEXT, suffix TEXT);
    CREATE TABLE heartbeats (username TEXT PRIMARY KEY, full_name TEXT, batch_id TEXT, user_type TEXT, current_case TEXT, last_seen TEXT);
    CREATE TABLE case_repository (id INTEGER PRIMARY KEY AUTOINCREMENT, case_id TEXT, client_name TEXT, phase TEXT, is_draft INTEGER, owner_username TEXT, owner_batch_id TEXT,
        submitted_by TEXT, submitted_by_batch TEXT, submitted_at TEXT, content TEXT, med_total TEXT, content_bytes INTEGER, created_at TEXT, updated_at TEXT,
        date_of_loss TEXT, sol_bar TEXT, sol_litigation TEXT, complaint_filed TEXT, discovery_cutoff TEXT, trial_date TEXT);
    INSERT INTO users (username, user_type, status, first_name, last_name) VALUES ('amy', 'Trainee', 'Approved', 'Amy', 'Trainee'), ('boss', 'Admin', 'Approved', 'Big', 'Boss');`);
const env = { DB: d1(sql), SESSION_SECRET: 'ci', DOCUMENTS: { get: async () => null, list: async () => ({ objects: [], truncated: false }) } };
const call = async (mod, method, url, body, user = 'amy', type = 'Trainee') => {
    sql.prepare(`INSERT INTO heartbeats (username, last_seen) VALUES (?, datetime('now')) ON CONFLICT(username) DO UPDATE SET last_seen = datetime('now')`).run(user);
    const cookie = 'lsh_session=' + encodeURIComponent(await utils.createSessionToken({ username: user, fullName: user, batchId: 'B1', userType: type }, env.SESSION_SECRET));
    const r = await mod['onRequest' + method]({ request: new Request('https://cms.test' + url, { method: method.toUpperCase(), headers: { cookie, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }), env, waitUntil() {} });
    return { status: r.status, body: r.headers.get('Content-Type') && /json/.test(r.headers.get('Content-Type')) ? await r.json() : null };
};

for (const id of ['MC-04', 'MC-100', 'MC-1000']) {
    let r = await call(updates, 'Post', '/api/mock-case-updates', { mock: id, notes: [{ date: '12/22/2026', staff: 'Amy', text: 'Called the client.' }], tasks: [] });
    check(r.status === 200 && r.body.success, `/api/mock-case-updates didn't save Notes on ${id}: ${JSON.stringify(r)}`);
    r = await call(updates, 'Get', '/api/mock-case-updates?mock=' + id);
    check(r.status === 200 && r.body.updates && r.body.updates.notes[0].text === 'Called the client.', `/api/mock-case-updates didn't read ${id} back: ${JSON.stringify(r)}`);
    r = await call(repo, 'Get', '/api/case-repository?library=' + id);
    check(r.status === 200 && r.body.success, `/api/case-repository ?library=${id} was refused: ${JSON.stringify(r)}`);
    r = await call(photos, 'Get', '/api/library-photos?img=' + encodeURIComponent(id + '/id'));
    check(r.status === 404, `/api/library-photos ?img=${id}/id was refused as an invalid photo (${r.status}): ${JSON.stringify(r.body)}`);
}
for (const id of ['MC-1', 'MC-1x', 'XMC-100']) {
    const r = await call(updates, 'Post', '/api/mock-case-updates', { mock: id, notes: [], tasks: [] });
    check(r.status === 400, `/api/mock-case-updates took "${id}" (${r.status})`);
}
// a library file numbered MC-100 can be edited by a trainer (the number has to be a library file's)
mock.MOCK_CASES.push({ id: 'MC-100', client: { name: 'Test Hundred' } });
let r = await call(edits, 'Put', '/api/mock-case-edits', { mock: 'MC-100', content: { html: {} }, facts: { name: 'Test Hundred' } }, 'boss', 'Admin');
check(r.status === 200 && r.body.mock === 'MC-100', `/api/mock-case-edits didn't take library file MC-100: ${JSON.stringify(r)}`);
r = await call(edits, 'Put', '/api/mock-case-edits', { mock: 'MC-1001', content: { html: {} }, facts: {} }, 'boss', 'Admin');
check(r.status === 400, `/api/mock-case-edits took MC-1001, which isn't a library file (${r.status})`);
mock.MOCK_CASES.pop();

console.log(`Checked MC numbers in ${files.length} files and the endpoints that take them.`);
if (failures.length) { console.log(`\n${failures.length} failure(s):`); failures.forEach((f, i) => console.log(`${i + 1}. ${f}`)); process.exit(1); }
console.log('Training Library numbers test passed (MC-01 to MC-1000 and on).');
