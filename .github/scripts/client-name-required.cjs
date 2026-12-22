// A case is saved, and given its permanent Case ID, only under a client's name.
// 💾 Save Case pressed on an empty editor used to save an "Unnamed Client" case with a Case ID from the firm's
// sequence, which then sat in My cases and in the trainers' Case Library.
//
// The real /api/case-repository (functions/api/case-repository.js) runs on an in-memory SQLite database standing
// in for D1, and the page's calls to it go to that handler. Checks:
//   - server: a new final case, or a draft being finalized, with no client name (or the editor's old
//     "Unnamed Client" fallback) is refused and takes no Case ID; a nameless draft (autosave) is still kept;
//     with a name, the case is saved with its Case ID;
//   - browser: 💾 Save Case and 🗄 Archive on an empty editor save nothing and say to enter the client's name
//     (the Client's Name field takes the cursor); with a name typed, Save Case saves it and shows its Case ID;
//   - a new case's first save is made once: an autosave and Save Case at the same moment carry the same key and make one
//     case (first-save-once.mjs checks the server side in full); the next new case has a key of its own.
// Usage: node .github/scripts/client-name-required.cjs   (from the repository root; needs `npm i playwright`, Node 22+)
const { chromium } = require('playwright');
const { DatabaseSync } = require('node:sqlite');
const { pathToFileURL } = require('url');
const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = process.cwd();
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };
const server = http.createServer((req, res) => {
    let f = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname)); if (f.endsWith('/')) f += 'index.html';
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); res.end(fs.readFileSync(f));
});
// D1's API over node:sqlite
function d1(db) {
    return {
        prepare(sql) {
            const make = (args) => ({
                bind: (...a) => make(a),
                async run() { const r = db.prepare(sql).run(...args); return { success: true, meta: { changes: r.changes } }; },
                async first() { const r = db.prepare(sql).get(...args); return r === undefined ? null : { ...r }; },
                async all() { return { results: db.prepare(sql).all(...args).map(r => ({ ...r })) }; }
            });
            return make([]);
        }
    };
}
const failures = []; const fail = (m) => failures.push(m);

(async () => {
    const utils = await import(pathToFileURL(path.join(ROOT, 'functions/_utils.js')).href);
    const api = await import(pathToFileURL(path.join(ROOT, 'functions/api/case-repository.js')).href);
    const sql = new DatabaseSync(':memory:');
    sql.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT UNIQUE, user_type TEXT, status TEXT, first_name TEXT, mi TEXT, last_name TEXT, suffix TEXT, training_start_date TEXT);
        CREATE TABLE case_reviews (id INTEGER PRIMARY KEY AUTOINCREMENT, case_repository_id INTEGER, case_id TEXT, trainee_username TEXT, client_name TEXT, training_day INTEGER,
            automated_findings TEXT, changed_sections TEXT, ai_review TEXT, ai_review_status TEXT, ai_reviewed_at TEXT, created_at TEXT, UNIQUE (case_repository_id, training_day));
        CREATE TABLE heartbeats (username TEXT PRIMARY KEY, full_name TEXT, batch_id TEXT, user_type TEXT, current_case TEXT, last_seen TEXT);
        CREATE TABLE case_repository (id INTEGER PRIMARY KEY AUTOINCREMENT, case_id TEXT, client_name TEXT, phase TEXT, is_draft INTEGER, owner_username TEXT, owner_batch_id TEXT,
            submitted_by TEXT, submitted_by_batch TEXT, submitted_at TEXT, content TEXT, med_total TEXT, content_bytes INTEGER, created_at TEXT, updated_at TEXT,
            date_of_loss TEXT, sol_bar TEXT, sol_litigation TEXT, complaint_filed TEXT, discovery_cutoff TEXT, trial_date TEXT);
        CREATE TABLE case_id_counter (id INTEGER PRIMARY KEY, value INTEGER); INSERT INTO case_id_counter VALUES (1, 0);
        CREATE TABLE case_versions (id INTEGER PRIMARY KEY AUTOINCREMENT, case_repository_id INTEGER, case_id TEXT, client_name TEXT, phase TEXT, is_draft INTEGER, content TEXT,
            med_total TEXT, saved_by TEXT, saved_by_batch TEXT, saved_at TEXT);
        INSERT INTO users (username, user_type, status, first_name, last_name) VALUES ('tia', 'Trainee', 'Approved', 'Tia', 'Trainee');`);
    const env = { DB: d1(sql), SESSION_SECRET: 'ci-secret' };
    const tia = `lsh_session=${encodeURIComponent(await utils.createSessionToken({ username: 'tia', fullName: 'Tia Trainee', batchId: 'B1', userType: 'Trainee' }, env.SESSION_SECRET))}`;
    const alive = () => sql.prepare(`INSERT INTO heartbeats (username, last_seen) VALUES ('tia', datetime('now')) ON CONFLICT(username) DO UPDATE SET last_seen = datetime('now')`).run();
    const post = async (body) => { alive(); const r = await api.onRequestPost({ request: new Request('http://x/api/case-repository', { method: 'POST', headers: { cookie: tia, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), env, waitUntil() {} }); return { status: r.status, body: await r.json() }; };
    const rows = () => sql.prepare(`SELECT id, case_id, client_name, is_draft FROM case_repository ORDER BY id`).all().map(r => ({ ...r }));
    const counter = () => sql.prepare(`SELECT value FROM case_id_counter WHERE id = 1`).get().value;
    const content = { html: {}, inputs: [], sels: [], keyed: {} };

    // ---- server ----
    for (const clientName of ['', '   ', 'Unnamed Client', undefined]) {
        const r = await post({ content, clientName, phase: 'Intake', isDraft: false, finalize: true, typeCode: 'MVA' });
        if (r.status !== 400 || r.body.success || !/client's name/.test(r.body.error || '')) fail(`a new final case named ${JSON.stringify(clientName)} wasn't refused: ${JSON.stringify(r)}`);
    }
    if (rows().length || counter() !== 0) fail(`a refused nameless save still made a case or used a Case ID: ${JSON.stringify({ rows: rows(), counter: counter() })}`);
    const draft = await post({ content, clientName: '', phase: 'Intake', isDraft: true });
    if (!draft.body.success || draft.body.caseId) fail(`a nameless draft (autosave) wasn't kept as a draft: ${JSON.stringify(draft)}`);
    const fin = await post({ id: draft.body.id, content, clientName: '', phase: 'Intake', isDraft: false, finalize: true, typeCode: 'MVA' });
    if (fin.status !== 400 || counter() !== 0 || rows()[0].case_id) fail(`finalizing a nameless draft wasn't refused: ${JSON.stringify(fin)}`);
    const named = await post({ id: draft.body.id, content, clientName: 'Nina Named', phase: 'Intake', isDraft: false, finalize: true, typeCode: 'MVA' });
    if (!named.body.success || !named.body.caseId || named.body.isDraft) fail(`finalizing the draft once it had a name didn't give it a Case ID: ${JSON.stringify(named)}`);
    const fresh = await post({ content, clientName: 'Fred Fresh', phase: 'Intake', isDraft: false, finalize: true, typeCode: 'MVA' });
    if (!fresh.body.success || !fresh.body.caseId) fail(`a new named case wasn't saved with a Case ID: ${JSON.stringify(fresh)}`);
    sql.exec(`DELETE FROM case_repository; DELETE FROM case_versions; DELETE FROM case_reviews; UPDATE case_id_counter SET value = 0`);

    // ---- browser ----
    await new Promise(r => server.listen(0, r));
    const base = `http://localhost:${server.address().port}/`;
    const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.on('pageerror', e => fail(`page error: ${e.message}`));
    page.on('dialog', d => d.accept());
    const posts = [];
    await page.route('**/api/**', async route => {
        const req = route.request(), u = new URL(req.url());
        const j = (o) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(o) });
        if (u.pathname === '/api/state') return j({ paused: false, announcement: { text: 'CI' }, alert: { active: false }, ping: null });
        if (u.pathname === '/api/case-repository') {
            if (req.method() === 'POST') posts.push(JSON.parse(req.postData()));
            alive();
            const request = new Request('http://x' + u.pathname + u.search, { method: req.method(), headers: { cookie: tia, 'Content-Type': 'application/json' }, body: req.method() === 'POST' ? req.postData() : undefined });
            const res = await (req.method() === 'POST' ? api.onRequestPost : api.onRequestGet)({ request, env, waitUntil() {} });
            return route.fulfill({ status: res.status, contentType: 'application/json', body: await res.text() });
        }
        return j({ success: true });
    });
    await page.addInitScript(() => sessionStorage.setItem('LSH_SESSION_V1', JSON.stringify({ username: 'tia', fullName: 'Tia Trainee', batchId: 'B1', userType: 'Trainee' })));
    await page.goto(base, { waitUntil: 'load' });
    await page.waitForTimeout(1200);
    const toasts = () => page.evaluate(() => [...document.querySelectorAll('#toast-container .toast')].map(t => t.textContent).join(' | '));

    // 💾 Save Case on the empty editor
    await page.click('#cab-save'); await page.waitForTimeout(800);
    let t = await toasts();
    if (posts.length || rows().length) fail(`Save Case on an empty editor saved a case: ${JSON.stringify(rows())}`);
    if (!/Enter the client's name before saving/.test(t)) fail(`Save Case on an empty editor didn't ask for the client's name: "${t}"`);
    if (/permanently assigned/.test(t)) fail(`Save Case on an empty editor said a Case ID was assigned: "${t}"`);
    if (!(await page.evaluate(() => document.activeElement && document.activeElement.id === 'client-name-field'))) fail('Client\'s Name didn\'t take the cursor');
    // 🗄 Archive on the empty editor
    await page.evaluate(() => document.querySelectorAll('#toast-container .toast').forEach(x => x.remove()));
    await page.click('#cab-archive'); await page.waitForTimeout(800);
    t = await toasts();
    if (posts.length || rows().length) fail(`Archive on an empty editor saved a draft: ${JSON.stringify(rows())}`);
    if (!/Enter the client's name before archiving/.test(t)) fail(`Archive on an empty editor didn't ask for the client's name: "${t}"`);
    // with a name, Save Case saves and shows the Case ID
    await page.evaluate(() => { const f = document.getElementById('client-name-field'); f.innerText = 'Sam Saved'; f.dispatchEvent(new Event('input', { bubbles: true })); });
    await page.click('#cab-save'); await page.waitForTimeout(1200);
    const saved = rows(), shown = (await page.textContent('#case-id-field')).trim();
    if (saved.length !== 1 || saved[0].client_name.toLowerCase() !== 'sam saved' || !saved[0].case_id || shown !== saved[0].case_id) fail(`Save Case with a name typed didn't save it with its Case ID: ${JSON.stringify({ saved, shown })}`);

    // a new case's first save is made once (app.js newCaseKey, functions/api/case-repository.js clientKey): an autosave on
    // its way and 💾 Save Case at the same moment used to make two cases of it
    await page.evaluate(() => window.newCase()); await page.waitForTimeout(600);
    await page.evaluate(() => { const f = document.getElementById('client-name-field'); f.innerText = 'Una Once'; f.dispatchEvent(new Event('input', { bubbles: true })); });
    const sent = posts.length;
    await page.evaluate(() => Promise.all([autoSaveProgress('ci-test'), saveCase()])); await page.waitForTimeout(600);
    const una = rows().filter(r => String(r.client_name).toLowerCase() === 'una once'), keys = posts.slice(sent).map(p => p.clientKey);
    if (keys.length !== 2 || !keys[0] || keys[0] !== keys[1]) fail(`the two first saves of one new case didn't carry the same key: ${JSON.stringify(keys)}`);
    if (una.length !== 1 || !una[0].case_id || una[0].is_draft !== 0 || (await page.textContent('#case-id-field')).trim() !== una[0].case_id) fail(`an autosave and Save Case of one new case at once didn't make one saved case: ${JSON.stringify(una)}`);
    // the next new case gets a key of its own
    await page.evaluate(() => window.newCase()); await page.waitForTimeout(600);
    await page.evaluate(() => { const f = document.getElementById('client-name-field'); f.innerText = 'Vic Next'; f.dispatchEvent(new Event('input', { bubbles: true })); });
    await page.click('#cab-save'); await page.waitForTimeout(800);
    const last = posts[posts.length - 1];
    if (!last.clientKey || last.clientKey === keys[0] || rows().filter(r => String(r.client_name).toLowerCase() === 'vic next').length !== 1 || rows().filter(r => String(r.client_name).toLowerCase() === 'una once').length !== 1) fail(`the next new case was saved over the last one, or reused its key: ${JSON.stringify({ key: last.clientKey, rows: rows() })}`);

    await browser.close(); server.close();
    if (failures.length) { console.error('FAILED:\n - ' + failures.join('\n - ')); process.exit(1); }
    console.log('A case is saved and given its Case ID only under a client\'s name (editor and server); a nameless draft is still kept.');
})().catch(e => { console.error(e); process.exit(1); });
