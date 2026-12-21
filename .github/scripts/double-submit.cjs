// One save per press: a double-click on a save key sends one save, never two.
//
// Checks:
//   - 💾 Save Case on a new case, double-clicked: one save (two made two cases, each with its own Case ID), and the
//     key works again once that save is back; 🗄 Archive the same (two made two drafts);
//   - Time & Billing: ✎ Add time by hand, Add time double-clicked: one time entry (the real /api/time on SQLite);
//   - Firm Calendar: Add to calendar double-clicked: one event, and no conflict with itself; Book it anyway (double-book)
//     double-clicked: one event, not two (the real /api/calendar on SQLite).
// Each save the test answers is held back a little, as a server far away would, so the second click lands while the
// first save is still on its way.
// Usage: node .github/scripts/double-submit.cjs   (from the repository root; needs `npm i playwright`, Node 22.13+)
const { chromium } = require('playwright');
const { DatabaseSync } = require('node:sqlite');
const http = require('http'); const fs = require('fs'); const path = require('path'); const { pathToFileURL } = require('url');
const ROOT = process.cwd();
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };
const server = http.createServer((req, res) => {
    let f = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname)); if (f.endsWith('/')) f += 'index.html';
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); res.end(fs.readFileSync(f));
});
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
        },
        async batch(stmts) { const out = []; for (const st of stmts) out.push(await st.run()); return out; }
    };
}
const addDays = (s, n) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const wait = (ms) => new Promise(r => setTimeout(r, ms));

const failures = []; const fail = (m) => failures.push(m);
(async () => {
    const utils = await import(pathToFileURL(path.join(ROOT, 'functions/_utils.js')).href);
    const timeApi = await import(pathToFileURL(path.join(ROOT, 'functions/api/time.js')).href);
    const calApi = await import(pathToFileURL(path.join(ROOT, 'functions/api/calendar.js')).href);
    const sql = new DatabaseSync(':memory:');
    sql.exec(`CREATE TABLE users (username TEXT PRIMARY KEY, user_type TEXT, status TEXT);
        CREATE TABLE heartbeats (username TEXT PRIMARY KEY, full_name TEXT, batch_id TEXT, user_type TEXT, current_case TEXT, last_seen TEXT);
        CREATE TABLE case_repository (id INTEGER PRIMARY KEY, case_id TEXT, client_name TEXT, date_of_loss TEXT, sol_bar TEXT, sol_litigation TEXT,
            complaint_filed TEXT, discovery_cutoff TEXT, trial_date TEXT, is_draft INTEGER, owner_username TEXT, updated_at TEXT);
        INSERT INTO users VALUES ('ci', 'Trainee', 'Approved');`);
    const env = { DB: d1(sql), SESSION_SECRET: 'ci-secret' };
    const token = await utils.createSessionToken({ username: 'ci', userType: 'Trainee', fullName: 'CI Trainee', batchId: 'B1' }, env.SESSION_SECRET);
    async function call(mod, method, url, body) {
        sql.prepare(`INSERT INTO heartbeats (username, last_seen) VALUES ('ci', datetime('now')) ON CONFLICT(username) DO UPDATE SET last_seen = datetime('now')`).run();
        const request = new Request(url, { method, headers: { cookie: `lsh_session=${token}`, 'content-type': 'application/json' }, body: body == null ? undefined : body });
        return mod['onRequest' + method[0] + method.slice(1).toLowerCase()]({ request, env });
    }

    await new Promise(r => server.listen(0, r));
    const base = `http://localhost:${server.address().port}/`;
    const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.on('pageerror', e => fail(`page error: ${e.message}`));
    page.on('dialog', d => d.accept());
    const casePosts = []; let caseN = 0;
    await page.route('**/api/**', async route => {
        const u = new URL(route.request().url()), m = route.request().method();
        const j = (o) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(o) });
        if (u.pathname === '/api/state') return j({ paused: false, announcement: { text: 'CI' }, alert: { active: false }, ping: null });
        if (u.pathname === '/api/case-repository' && m === 'POST') {
            const b = JSON.parse(route.request().postData()); casePosts.push(b);
            await wait(500); caseN++;
            return j({ success: true, id: 100 + caseN, caseId: b.isDraft ? null : 'LSH-2026-MVA-00010' + caseN, isDraft: !!b.isDraft });
        }
        if (u.pathname === '/api/case-repository') return j({ success: true, cases: [] });
        if (u.pathname === '/api/calendar-google') return j({ success: true, configured: false, connected: false });
        if (u.pathname === '/api/time' || u.pathname === '/api/calendar') {
            const r = route.request();
            if (r.method() !== 'GET') await wait(500);
            const res = await call(u.pathname === '/api/time' ? timeApi : calApi, r.method(), r.url(), r.postData());
            return route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: await res.text() });
        }
        return j({ success: true });
    });
    await page.addInitScript(() => sessionStorage.setItem('LSH_SESSION_V1', JSON.stringify({ username: 'ci', fullName: 'CI Trainee', batchId: 'B1', userType: 'Trainee' })));
    await page.goto(base, { waitUntil: 'load' });
    await page.waitForTimeout(1200);

    // 1. 💾 Save Case on a new case, double-clicked: one save
    await page.evaluate(() => { document.getElementById('client-name-field').innerText = 'Dana Doubleclick'; });
    await page.dblclick('#cab-save');
    await page.waitForTimeout(1300);
    const creates = casePosts.filter(p => p.id == null);
    if (creates.length !== 1) fail(`a double-click on Save Case sent ${creates.length} saves of the new case (${JSON.stringify(casePosts.map(p => ({ id: p.id, finalize: p.finalize })))})`);
    if (await page.textContent('#case-id-field') !== 'LSH-2026-MVA-000101') fail(`the case didn't take the one Case ID it was given (${await page.textContent('#case-id-field')})`);
    // the key still works once that save is back: now ⟳ Update Case, on the same case
    casePosts.length = 0;
    await page.click('#cab-save'); await page.waitForTimeout(900);
    if (casePosts.length !== 1 || casePosts[0].id !== 101) fail(`Update Case after the save didn't update the case it made: ${JSON.stringify(casePosts.map(p => p.id))}`);

    // 2. 🗄 Archive on a new case, double-clicked: one draft
    await page.evaluate(() => { currentCaseId = null; currentCaseIsDraft = false; currentCaseCanEdit = true; document.getElementById('client-name-field').innerText = 'Arlo Archive'; });
    casePosts.length = 0;
    await page.dblclick('#cab-archive');
    await page.waitForTimeout(1300);
    if (casePosts.filter(p => p.id == null).length !== 1) fail(`a double-click on Archive sent ${casePosts.length} saves (${JSON.stringify(casePosts.map(p => ({ id: p.id, isDraft: p.isDraft })))})`);

    // 3. Time & Billing: Add time by hand, double-clicked: one entry
    await page.evaluate(() => { currentCaseId = null; document.getElementById('client-name-field').innerText = ''; ttOpen(); });
    await page.waitForSelector('#tt-root [data-tt="manual"]', { timeout: 5000 }).catch(() => fail('the Time tab has no "Add time by hand"'));
    await page.click('#tt-root [data-tt="manual"]');
    await page.fill('#tt-hours', '0.5'); await page.dispatchEvent('#tt-hours', 'input');
    await page.fill('#tt-desc', 'Filed the intake packet'); await page.dispatchEvent('#tt-desc', 'input');
    await page.dblclick('#tt-root [data-tt="save-manual"]');
    await page.waitForTimeout(1500);
    const entries = sql.prepare(`SELECT * FROM time_entries WHERE owner_username = 'ci'`).all();
    if (entries.length !== 1) fail(`a double-click on Add time saved ${entries.length} entries`);
    else if (entries[0].seconds !== 1800) fail(`the entry isn't the 0.5 h typed: ${JSON.stringify(entries[0])}`);

    // 4. Firm Calendar: Add to calendar, double-clicked: one event, no conflict with itself
    const day = addDays(new Date().toISOString().slice(0, 10), 21);
    const sunday = addDays(day, (7 - new Date(day + 'T00:00:00Z').getUTCDay()) % 7);   // a Sunday evening: nothing standing on it
    await page.evaluate((d) => { showTab('calendar'); fcNewOn(d); }, sunday);
    await page.waitForSelector('#fcf-title', { timeout: 5000 });
    await page.fill('#fcf-title', 'Call back Mr. Twice'); await page.dispatchEvent('#fcf-title', 'input');
    await page.fill('#fcf-start', '19:00'); await page.dispatchEvent('#fcf-start', 'change');
    await page.fill('#fcf-end', '19:30'); await page.dispatchEvent('#fcf-end', 'change');
    await page.dblclick('#fc-side button:has-text("Add to calendar")');
    await page.waitForTimeout(2000);
    const events = sql.prepare(`SELECT * FROM calendar_events WHERE owner_username = 'ci'`).all();
    if (events.length !== 1) fail(`a double-click on Add to calendar saved ${events.length} events`);
    if (await page.locator('#fc-side .avail.bad .slot').count()) fail('a double-click on Add to calendar showed the event as a conflict with itself');
    // ...and Book it anyway (double-book), double-clicked: one more event, not two (the conflict check is skipped then)
    await page.evaluate((d) => fcNewOn(d), sunday);
    await page.waitForSelector('#fcf-title', { timeout: 5000 });
    await page.fill('#fcf-title', 'Overlapping call'); await page.dispatchEvent('#fcf-title', 'input');
    await page.fill('#fcf-start', '19:00'); await page.dispatchEvent('#fcf-start', 'change');
    await page.fill('#fcf-end', '19:30'); await page.dispatchEvent('#fcf-end', 'change');
    await page.click('#fc-side button:has-text("Add to calendar")');
    await page.waitForSelector('#fc-side button:has-text("Book it anyway")', { timeout: 5000 }).catch(() => fail('booking over the first event was not refused as a conflict'));
    await page.dblclick('#fc-side button:has-text("Book it anyway")');
    await page.waitForTimeout(2000);
    const overlapping = sql.prepare(`SELECT COUNT(*) AS n FROM calendar_events WHERE owner_username = 'ci' AND title = 'Overlapping call'`).get().n;
    if (overlapping !== 1) fail(`a double-click on Book it anyway saved ${overlapping} events`);

    await browser.close(); server.close();
    if (failures.length) { console.error('FAILED:\n - ' + failures.join('\n - ')); process.exit(1); }
    console.log('One save per press: Save Case, Archive, Add time, Add to calendar and Book it anyway each save once on a double-click.');
})().catch(e => { console.error(e); process.exit(1); });
