// 👥 Trainee Cases test: a trainer sees the cases their trainees saved (trainee-cases.js, a tab of the Case Library window).
// The real /api/case-repository and /api/users (functions/api/) run on an in-memory SQLite database standing in for D1,
// and the browser's calls to them go to those handlers with the signed-in person's own session cookie.
//
// Checks (server): two trainees each save a case through the real endpoint (one of them a draft and a case on a Training
// Library file too); a trainer saves one of their own; a trainee's list holds only their own cases and another
// trainee's case is refused to them by id (nothing widened); an Admin's list holds everyone's.
// Checks (browser, as the trainer): the sidebar's Trainer tools have 👥 Trainee Cases with the trainees' case count; it opens
// the Case Library window on the 👥 Trainee cases tab; each trainee's cases are under their name and Batch ID, the trainee
// with the newest activity first, with counts; the trainers' own cases aren't listed; the library-file case is tagged with its
// file; the search (trainee, client, Case ID) and the Batch chips filter it; 👁 View opens the case read-only in the
// case-logs-view-modal, in front of the window, with no case loaded into the editor and nothing saved, and closing it (Close or
// Escape) goes back to the trainee list, not the editor; ✏ Open in editor asks
// first (cancelled: nothing opens).
// Checks (browser, as a trainee, and in a trainer's Trainee view): no 👥 Trainee Cases button, no tab, and
// openTraineeCases() / openCaseLibrary('trainees') never show it.
// Checks (?traineeCase=<Case ID>, the course's link): a trainer lands on the tab searched to it and 👁 View of that case, the
// parameter taken from the address; a trainee and the Trainee view see nothing.
// Usage: node .github/scripts/trainee-cases.cjs   (from the repository root; needs `npm i playwright`, Node 22.13+)
// SHOTS=/some/dir also saves screenshots of the panel at 1366×768.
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
    return { prepare(sql) {
        const make = (args) => ({ bind: (...a) => make(a),
            async run() { const r = db.prepare(sql).run(...args); return { success: true, meta: { changes: r.changes } }; },
            async first() { const r = db.prepare(sql).get(...args); return r === undefined ? null : { ...r }; },
            async all() { return { results: db.prepare(sql).all(...args).map(r => ({ ...r })) }; } });
        return make([]);
    } };
}
const failures = []; const fail = (m) => failures.push(m);
const PEOPLE = {
    tia: { username: 'tia', fullName: 'Tia Trainee', batchId: 'B100', userType: 'Trainee' },
    ben: { username: 'ben', fullName: 'Ben Lim', batchId: 'B200', userType: 'Trainee' },
    'trainer-ci': { username: 'trainer-ci', fullName: 'Terry Trainer', batchId: 'ADMIN', userType: 'Admin' },
    'trainer-two': { username: 'trainer-two', fullName: 'Tess Coach', batchId: 'ADMIN', userType: 'Admin' }
};

(async () => {
    const utils = await import(pathToFileURL(path.join(ROOT, 'functions/_utils.js')).href);
    const repo = await import(pathToFileURL(path.join(ROOT, 'functions/api/case-repository.js')).href);
    const usersApi = await import(pathToFileURL(path.join(ROOT, 'functions/api/users.js')).href);
    const sql = new DatabaseSync(':memory:');
    sql.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, first_name TEXT, mi TEXT, last_name TEXT, suffix TEXT, email TEXT, user_type TEXT, batch_id TEXT,
            username TEXT UNIQUE, password TEXT, status TEXT, training_start_date TEXT, created_at TEXT DEFAULT (datetime('now')));
        CREATE TABLE heartbeats (username TEXT PRIMARY KEY, full_name TEXT, batch_id TEXT, user_type TEXT, current_case TEXT, last_seen TEXT);
        CREATE TABLE case_reviews (id INTEGER PRIMARY KEY AUTOINCREMENT, case_repository_id INTEGER, case_id TEXT, trainee_username TEXT, client_name TEXT, training_day INTEGER,
            automated_findings TEXT, changed_sections TEXT, ai_review TEXT, ai_review_status TEXT, ai_reviewed_at TEXT, created_at TEXT, UNIQUE (case_repository_id, training_day));
        CREATE TABLE case_repository (id INTEGER PRIMARY KEY AUTOINCREMENT, case_id TEXT, client_name TEXT, phase TEXT, is_draft INTEGER, owner_username TEXT, owner_batch_id TEXT,
            submitted_by TEXT, submitted_by_batch TEXT, submitted_at TEXT, content TEXT, med_total TEXT, content_bytes INTEGER, created_at TEXT, updated_at TEXT,
            date_of_loss TEXT, sol_bar TEXT, sol_litigation TEXT, complaint_filed TEXT, discovery_cutoff TEXT, trial_date TEXT);
        CREATE TABLE case_id_counter (id INTEGER PRIMARY KEY, value INTEGER); INSERT INTO case_id_counter VALUES (1, 0);
        CREATE TABLE case_versions (id INTEGER PRIMARY KEY AUTOINCREMENT, case_repository_id INTEGER, case_id TEXT, client_name TEXT, phase TEXT, is_draft INTEGER, content TEXT,
            med_total TEXT, saved_by TEXT, saved_by_batch TEXT, saved_at TEXT);
        INSERT INTO users (first_name, last_name, user_type, batch_id, username, status) VALUES
            ('Tia', 'Trainee', 'Trainee', 'B100', 'tia', 'Approved'), ('Ben', 'Lim', 'Trainee', 'B200', 'ben', 'Approved'),
            ('Terry', 'Trainer', 'Admin', 'ADMIN', 'trainer-ci', 'Approved'), ('Tess', 'Coach', 'Admin', 'ADMIN', 'trainer-two', 'Approved');`);
    const env = { DB: d1(sql), SESSION_SECRET: 'ci-secret' };
    const cookies = {};
    for (const [u, p] of Object.entries(PEOPLE)) cookies[u] = `lsh_session=${encodeURIComponent(await utils.createSessionToken(p, env.SESSION_SECRET))}`;
    const seen = (u) => sql.prepare(`INSERT INTO heartbeats (username, last_seen) VALUES (?, datetime('now')) ON CONFLICT(username) DO UPDATE SET last_seen = datetime('now')`).run(u);
    Object.keys(PEOPLE).forEach(seen);
    const get = async (qs, who) => { const r = await repo.onRequestGet({ request: new Request('http://x/api/case-repository' + (qs ? '?' + qs : ''), { headers: { cookie: cookies[who] } }), env }); return { status: r.status, body: await r.json() }; };
    const save = async (who, body) => {
        seen(who);
        const r = await repo.onRequestPost({ request: new Request('http://x/api/case-repository', { method: 'POST', headers: { cookie: cookies[who], 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), env, waitUntil() {} });
        return r.json();
    };
    // A saved case the way the editor sends it (its Case Notes say whose it is, for the read-only view).
    const content = (note, extra) => Object.assign({ html: { notes: `<tr><td><div contenteditable="true">10/01/2026</div></td><td></td><td><div contenteditable="true">${note}</div></td><td></td></tr>` }, inputs: [], sels: [], keyed: {} }, extra || {});
    const stamp = (id, t) => sql.prepare(`UPDATE case_repository SET updated_at = ? WHERE id = ?`).run(t, id);

    // ---- two trainees each save a case; Ben also a draft and his case on a Training Library file; trainers save their own ----
    const tiaCase = await save('tia', { content: content('Tia spoke to the GEICO adjuster.'), clientName: 'Saoirse Featherstonhaugh', phase: 'Intake', isDraft: false, finalize: true, typeCode: 'MVA', clientKey: 'key-tia-000001' });
    const benCase = await save('ben', { content: content('Ben requested the police report.'), clientName: 'Rhys Acheson', phase: 'Treatment', isDraft: false, finalize: true, typeCode: 'SNF', clientKey: 'key-ben-000001' });
    const benDraft = await save('ben', { content: content('Draft only.'), clientName: 'Niamh Beauchamp', phase: 'Intake', isDraft: true, clientKey: 'key-ben-000002' });
    const benLib = await save('ben', { content: content('Ben on the library file.', { trainingLibraryId: 'MC-04' }), clientName: 'Maria Santos', phase: 'Intake', isDraft: false, finalize: true, typeCode: 'MVA', clientKey: 'key-ben-000003' });
    const ownCase = await save('trainer-ci', { content: content('The trainer\'s own.'), clientName: 'Trainer Own Case', phase: 'Intake', isDraft: false, finalize: true, typeCode: 'MVA', clientKey: 'key-trn-000001' });
    const otherTrainer = await save('trainer-two', { content: content('Another trainer\'s.'), clientName: 'Coach Demo Case', phase: 'Intake', isDraft: false, finalize: true, typeCode: 'DOG', clientKey: 'key-trn-000002' });
    [tiaCase, benCase, benDraft, benLib, ownCase, otherTrainer].forEach((r, i) => { if (!r || !r.success || !r.id) fail(`save ${i + 1} failed: ${JSON.stringify(r)}`); });
    // Tia's activity is the newest, so she is listed first.
    stamp(benCase.id, '2026-10-01 09:00:00'); stamp(benDraft.id, '2026-10-02 09:00:00'); stamp(benLib.id, '2026-10-03 09:00:00');
    stamp(tiaCase.id, '2026-10-05 09:00:00'); stamp(ownCase.id, '2026-10-06 09:00:00'); stamp(otherTrainer.id, '2026-10-06 10:00:00');

    // ---- server: nothing widened for a trainee ----
    let r = await get('', 'tia');
    const ids = (x) => (x.body.cases || []).map(c => c.id).sort((a, b) => a - b).join();
    if (!r.body.success || ids(r) !== String(tiaCase.id) || r.body.cases.some(c => c.ownerUsername !== 'tia')) fail(`a trainee's /api/case-repository holds more than their own case: ${JSON.stringify(r.body).slice(0, 300)}`);
    r = await get('', 'ben');
    if (ids(r) !== [benCase.id, benDraft.id, benLib.id].sort((a, b) => a - b).join()) fail(`Ben's list: ${ids(r)}`);
    r = await get('id=' + benCase.id, 'tia');
    if (r.status !== 403 || r.body.case) fail(`a trainee opened another trainee's case by id: ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
    r = await get('', 'trainer-ci');
    if ((r.body.cases || []).length !== 6) fail(`an Admin's list has ${(r.body.cases || []).length} cases (expected all 6)`);
    const libItem = (r.body.cases || []).find(c => c.id === benLib.id);
    if (!libItem || libItem.libraryId !== 'MC-04') fail(`Ben's library-file case isn't marked with its file in the list: ${JSON.stringify(libItem)}`);
    const u = await (await usersApi.onRequestGet({ request: new Request('http://x/api/users', { headers: { cookie: cookies.tia } }), env })).status;
    if (u !== 403 && u !== 401) fail(`a trainee can read /api/users (status ${u})`);

    // ---- browser ----
    await new Promise(res => server.listen(0, res));
    const base = `http://localhost:${server.address().port}/`;
    const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
    async function open(who, { traineeView = false, query = '' } = {}) {
        const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
        const page = await ctx.newPage();
        const log = { opened: [], posts: 0 };
        page.on('pageerror', e => fail(`${who}: page error: ${e.message}`));
        page.on('dialog', d => d.dismiss());   // ✏ Open in editor's question: cancelled
        await page.route(/cdn\.tailwindcss\.com|html2pdf/, r2 => r2.fulfill({ contentType: 'text/javascript', body: '' }));
        await page.route('**/api/**', async route => {
            const req = route.request(), url = new URL(req.url());
            const asWho = { headers: { cookie: cookies[who] } };
            if (url.pathname === '/api/case-repository') {
                if (req.method() !== 'GET') { log.posts++; return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true }) }); }
                if (url.searchParams.get('id')) log.opened.push(+url.searchParams.get('id'));
                const res = await repo.onRequestGet({ request: new Request('http://x' + url.pathname + url.search, asWho), env });
                return route.fulfill({ status: res.status, contentType: 'application/json', body: await res.text() });
            }
            if (url.pathname === '/api/users') {
                const res = await usersApi.onRequestGet({ request: new Request('http://x/api/users', asWho), env });
                return route.fulfill({ status: res.status, contentType: 'application/json', body: await res.text() });
            }
            if (url.pathname === '/api/state') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ paused: false, locked: false, announcement: { text: '' }, alert: { active: false }, ping: null, pings: [] }) });
            return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true }) });
        });
        await page.addInitScript(([s, tv]) => { sessionStorage.setItem('LSH_SESSION_V1', JSON.stringify(s)); if (tv) sessionStorage.setItem('LSH_TRAINEE_VIEW_V1', '1'); }, [PEOPLE[who], traineeView]);
        await page.goto(base + query, { waitUntil: 'load' });
        await page.waitForTimeout(1200);
        return { page, ctx, log };
    }
    const shot = async (page, name) => { if (process.env.SHOTS) { fs.mkdirSync(process.env.SHOTS, { recursive: true }); await page.screenshot({ path: path.join(process.env.SHOTS, name) }); } };

    // the trainer
    {
        const { page, ctx, log } = await open('trainer-ci');
        await page.waitForSelector('#tc-open-btn', { state: 'visible', timeout: 5000 }).catch(() => fail('the trainer has no 👥 Trainee Cases button'));
        const order = await page.$$eval('#sb-trainer button', els => els.map(e => e.id));
        if (!(order.indexOf('tc-open-btn') > order.indexOf('intake-open-btn') && order.indexOf('tc-open-btn') < order.indexOf('fc-open-btn'))) fail(`👥 Trainee Cases isn't between the Intake Folder and the Firm Calendar: ${order.join()}`);
        await page.waitForFunction(() => document.getElementById('tc-open-count').textContent === '4', null, { timeout: 5000 })
            .catch(async () => fail(`the button's count is "${await page.textContent('#tc-open-count')}" (expected 4: the trainees' cases, not the trainers')`));
        await page.evaluate(() => document.getElementById('tc-open-btn').scrollIntoView({ block: 'center' }));
        await shot(page, 'trainee-cases-sidebar-1366x768.png');
        await page.click('#tc-open-btn');
        await page.waitForSelector('#tc-list [data-tc-trainee]', { timeout: 5000 }).catch(() => fail('👥 Trainee Cases didn\'t list the trainees'));
        if (!/Trainee cases/.test(await page.textContent('#cl-tabs button.on').catch(() => ''))) fail('the 👥 Trainee cases tab isn\'t the one shown');
        const groups = await page.$$eval('#tc-list [data-tc-trainee]', els => els.map(e => ({ who: e.dataset.tcTrainee, head: e.querySelector('.tc-ghead').textContent.replace(/\s+/g, ' '), cases: Array.from(e.querySelectorAll('[data-tc-case]')).map(x => +x.dataset.tcCase) })));
        if (groups.map(g => g.who).join() !== 'tia,ben') fail(`the trainees listed: ${groups.map(g => g.who).join()} (expected tia then ben: newest activity first, no trainers)`);
        const tia = groups.find(g => g.who === 'tia'), ben = groups.find(g => g.who === 'ben');
        if (!tia || !/Tia Trainee/.test(tia.head) || !/Batch B100/.test(tia.head) || !/1 case\b/.test(tia.head) || tia.cases.join() !== String(tiaCase.id)) fail(`Tia's group: ${JSON.stringify(tia)}`);
        if (!ben || !/Ben Lim/.test(ben.head) || !/Batch B200/.test(ben.head) || !/3 cases · 2 saved · 1 draft/.test(ben.head) || ben.cases.join() !== [benLib.id, benDraft.id, benCase.id].join()) fail(`Ben's group (newest case first): ${JSON.stringify(ben)}`);
        const row = async (id) => (await page.textContent(`#tc-list [data-tc-case="${id}"]`).catch(() => '')).replace(/\s+/g, ' ');
        const tiaRow = await row(tiaCase.id);
        if (!tiaRow.includes('Saoirse Featherstonhaugh') || !tiaRow.includes(tiaCase.caseId) || !/SAVED/.test(tiaRow) || !/MVA · Intake/.test(tiaRow) || !/Last updated/.test(tiaRow)) fail(`Tia's case row: ${tiaRow}`);
        if (!/NO CASE ID YET/.test(await row(benDraft.id)) || !/DRAFT/.test(await row(benDraft.id))) fail(`Ben's draft row: ${await row(benDraft.id)}`);
        if (!/TRAINING LIBRARY · MC-04/.test(await row(benLib.id))) fail(`Ben's library-file case isn't tagged with its file: ${await row(benLib.id)}`);
        if (/Trainer Own Case|Coach Demo Case/.test(await page.textContent('#tc-list'))) fail('trainers\' own cases are listed as trainees\' work');
        await shot(page, 'trainee-cases-1366x768.png');

        // search and the batch chips
        const listed = () => page.$$eval('#tc-list [data-tc-case]', els => els.map(e => +e.dataset.tcCase).join());
        await page.fill('#tc-q', 'acheson');
        if (await listed() !== String(benCase.id)) fail(`searching a client: ${await listed()}`);
        await page.fill('#tc-q', tiaCase.caseId);
        if (await listed() !== String(tiaCase.id)) fail(`searching a Case ID: ${await listed()}`);
        await page.fill('#tc-q', 'ben lim');
        if (await listed() !== [benLib.id, benDraft.id, benCase.id].join()) fail(`searching a trainee's name: ${await listed()}`);
        await page.fill('#tc-q', 'nobody like this');
        if (!/No trainee's cases match/.test(await page.textContent('#tc-list'))) fail('a search with no matches doesn\'t say so');
        await page.fill('#tc-q', '');
        await page.click('#tc-batches button[data-batch="B100"]');
        if (await listed() !== String(tiaCase.id)) fail(`the B100 chip: ${await listed()}`);
        await shot(page, 'trainee-cases-batch-1366x768.png');
        await page.click('#tc-batches button[data-batch=""]');
        if ((await listed()).split(',').length !== 4) fail(`All batches: ${await listed()}`);

        // 👁 View: read-only, in front of the window, nothing loaded into the editor or saved
        const editorBefore = await page.evaluate(() => typeof currentCaseId === 'undefined' ? null : currentCaseId);
        await page.click(`#tc-list [data-tc-case="${tiaCase.id}"] button:has-text("View")`);
        await page.waitForFunction(() => /Saoirse Featherstonhaugh/.test(document.getElementById('case-logs-view-title').textContent) && document.getElementById('case-logs-view-body').textContent.length > 20, null, { timeout: 5000 })
            .catch(async () => fail(`👁 View didn't show the case: ${await page.textContent('#case-logs-view-modal').catch(() => '')}`));
        if (!/Tia spoke to the GEICO adjuster/.test(await page.textContent('#case-logs-view-body'))) fail('the read-only view doesn\'t show the case\'s notes');
        const front = await page.evaluate(() => { const v = document.getElementById('case-logs-view-modal'), r = v.querySelector('.modal-box').getBoundingClientRect(); const top = document.elementFromPoint(r.left + r.width / 2, r.top + 20); return v.classList.contains('open') && v.contains(top); });
        if (!front) fail('the read-only view opened behind the Case Library window');
        const editable = await page.$$eval('#case-logs-view-body [contenteditable="true"], #case-logs-view-body input:not([disabled]), #case-logs-view-body textarea, #case-logs-view-body select', els => els.length);
        if (editable) fail(`the read-only view has ${editable} editable field(s)`);
        await shot(page, 'trainee-cases-view-1366x768.png');
        const editorAfter = await page.evaluate(() => typeof currentCaseId === 'undefined' ? null : currentCaseId);
        if (editorAfter !== editorBefore || editorAfter === tiaCase.id) fail(`👁 View loaded the case into the editor (currentCaseId ${editorAfter})`);
        if (!log.opened.includes(tiaCase.id)) fail('👁 View didn\'t ask for the case');
        await page.click('#case-logs-view-modal button:has-text("Close")');
        // closing the view (Close, or Escape: only the window in front) goes back to the trainee list, not the editor
        const backToList = () => page.evaluate(() => ({ view: document.getElementById('case-logs-view-modal').classList.contains('open'), lib: document.getElementById('case-library-modal').classList.contains('open'), list: !!document.getElementById('tc-list'), front: document.getElementById('case-logs-view-modal').classList.contains('tc-front') }));
        let back = await backToList();
        if (back.view || !back.lib || !back.list || back.front) fail(`Close on the read-only view should go back to the trainee list: ${JSON.stringify(back)}`);
        await page.click(`#tc-list [data-tc-case="${tiaCase.id}"] button:has-text("View")`);
        await page.waitForFunction(() => document.getElementById('case-logs-view-modal').classList.contains('open'), null, { timeout: 5000 }).catch(() => fail('👁 View didn\'t open a second time'));
        await page.evaluate(() => document.activeElement && document.activeElement.blur && document.activeElement.blur());
        await page.keyboard.press('Escape'); await page.waitForTimeout(200);
        back = await backToList();
        if (back.view || !back.lib || !back.list) fail(`Escape on the read-only view should close it only and leave the trainee list: ${JSON.stringify(back)}`);
        // and even with the Case Library window closed behind it, closing the view goes back to the list
        await page.click(`#tc-list [data-tc-case="${tiaCase.id}"] button:has-text("View")`);
        await page.waitForFunction(() => document.getElementById('case-logs-view-modal').classList.contains('open'), null, { timeout: 5000 }).catch(() => {});
        await page.evaluate(() => closeCaseLibrary());
        await page.click('#case-logs-view-modal button:has-text("Close")');
        back = await backToList();
        if (back.view || !back.lib || !back.list) fail(`closing the read-only view should reopen the trainee list: ${JSON.stringify(back)}`);
        // ✏ Open in editor asks first; cancelled, nothing opens
        const asked = log.opened.length;
        await page.click(`#tc-list [data-tc-case="${benCase.id}"] button:has-text("Open in editor")`);
        await page.waitForTimeout(300);
        if (log.opened.length !== asked) fail('✏ Open in editor opened the case without asking (or after Cancel)');
        if (!(await page.isVisible('#case-library-modal'))) fail('cancelling ✏ Open in editor closed the window');
        if (log.posts) fail(`${log.posts} save(s) were sent while a trainer looked at trainees' cases`);
        await ctx.close();
    }
    // ?traineeCase=<Case ID> (the course's 📄 Case Output Summary link): a trainer lands on the tab searched to it and 👁 View
    // of that case; the address loses the parameter; a trainee and the Trainee view get nothing
    {
        const { page, ctx, log } = await open('trainer-ci', { query: '?traineeCase=' + encodeURIComponent(tiaCase.caseId) });
        await page.waitForFunction(() => document.getElementById('case-logs-view-modal') && document.getElementById('case-logs-view-modal').classList.contains('open'), null, { timeout: 8000 })
            .catch(() => fail('?traineeCase= didn\'t open the case in 👁 View for a trainer'));
        if (!log.opened.includes(tiaCase.id)) fail(`?traineeCase= opened the wrong case: ${JSON.stringify(log.opened)}`);
        const q = await page.inputValue('#tc-q').catch(() => null);
        if (q !== tiaCase.caseId) fail(`?traineeCase= didn't search the Trainee cases tab to the Case ID: "${q}"`);
        if (/traineeCase/.test(page.url())) fail(`the address keeps ?traineeCase= after it was used: ${page.url()}`);
        if (log.posts) fail(`?traineeCase= sent ${log.posts} save(s)`);
        await ctx.close();
    }
    for (const [who, opts, label] of [['tia', {}, 'a trainee'], ['trainer-ci', { traineeView: true }, 'a trainer\'s Trainee view']]) {
        const { page, ctx, log } = await open(who, Object.assign({ query: '?traineeCase=' + encodeURIComponent(benCase.caseId) }, opts));
        await page.waitForTimeout(600);
        if (await page.isVisible('#tc-list') || await page.isVisible('#case-logs-view-modal.open')) fail(`${label}: ?traineeCase= showed a trainee's case`);
        if (log.opened.includes(benCase.id)) fail(`${label}: ?traineeCase= asked for another trainee's case`);
        await ctx.close();
    }
    // a trainee, and the trainer's Trainee view: no button, no tab
    for (const [who, opts, label] of [['tia', {}, 'a trainee'], ['trainer-ci', { traineeView: true }, 'a trainer\'s Trainee view']]) {
        const { page, ctx } = await open(who, opts);
        if (await page.isVisible('#tc-open-btn')) fail(`${label} sees the 👥 Trainee Cases button`);
        await page.evaluate(() => { if (window.openTraineeCases) openTraineeCases(); });
        await page.waitForTimeout(200);
        if (await page.isVisible('#tc-list')) fail(`${label}: openTraineeCases() showed the trainees' cases`);
        await page.evaluate(() => openCaseLibrary('trainees'));
        await page.waitForTimeout(300);
        const tabs = await page.textContent('#cl-tabs').catch(() => '');
        if (/Trainee cases/.test(tabs) || await page.isVisible('#tc-list')) fail(`${label} gets the 👥 Trainee cases tab`);
        await ctx.close();
    }

    await browser.close(); server.close();
    if (failures.length) { console.log(`\n${failures.length} failure(s):`); failures.forEach((m, i) => console.log(`${i + 1}. ${m}`)); process.exit(1); }
    console.log('Trainee Cases test passed (a trainer sees each trainee\'s cases by name and batch, opens one read-only; trainees see only their own and no button).');
})().catch(e => { console.error(e); failures.forEach((m, i) => console.log(`${i + 1}. ${m}`)); process.exit(1); });
