// 📅 Atty. Elijah Thorne's calendar: John Doe v. Robert Smith's lead counsel (the Case Management course's case) on the
// Firm Calendar, and a save that is refused says so.
// The owner: "save schedule Calendar is not working and also add elijah thorne on the calendar". A trainee scheduling
// from John Doe's case (Attorney: Elijah Thorne) had no calendar for him, so the event went on Atty. Marcus Reyes's,
// whose standing week is full: John Doe's hearing on 06/22/2027 was refused as a double-booking with Reyes's calls, and
// the only sign was the clash box at the foot of the form, so Add to calendar read as doing nothing.
// The real calendar API (functions/api/calendar.js, calendar-feed.js, functions/_calendar.js) on an in-memory SQLite
// database standing in for D1, then the real page in a browser.
// Checks:
//   - the calendars include Atty. Elijah Thorne (one of the Firm Calendar's, not the Attorney's Calendar's), with no
//     standing schedule in any week, so a court date on his calendar saves on the first press (the same date and time on
//     a busy attorney's calendar is still a double-booking);
//   - his subscribe link (cal=thorne) carries what the trainee scheduled on his calendar, named for him;
//   - in the page: a case whose Attorney field is Elijah Thorne schedules on his calendar (the form picks him), and the
//     hearing is saved there with the case linked and "Added on Atty. Elijah Thorne's calendar";
//   - the 📋 Docketing check (docket-grader.js) on John Doe's case grades against his calendar: a date on it scores the
//     point for the attorney's calendar, one saved on another calendar since his calendar was added doesn't, and one
//     saved before it was added (it went on the first calendar shown, there was no other) still counts;
//   - a case of Atty. Marcus Reyes's: a time his standing schedule already has is refused, and the page says so (a toast
//     "Not saved yet: that time is already booked (Atty. Marcus Reyes)…") beside the clash box and its Book it anyway;
//   - no <select> or contenteditable added to the page (the case editor saves those by position).
// Usage: node .github/scripts/calendar-thorne.cjs   (from the repository root; needs playwright, Node 22.13+)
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
                async run() { db.prepare(sql).run(...args); return { success: true }; },
                async first() { const r = db.prepare(sql).get(...args); return r === undefined ? null : { ...r }; },
                async all() { return { results: db.prepare(sql).all(...args).map(r => ({ ...r })) }; }
            });
            return make([]);
        },
        async batch(stmts) { const out = []; for (const st of stmts) out.push(await st.run()); return out; }
    };
}
const addDays = (s, n) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const wd = (s) => new Date(s + 'T00:00:00Z').getUTCDay();
(async () => {
    const failures = []; const fail = (m) => failures.push(m);
    const utils = await import(pathToFileURL(path.join(ROOT, 'functions/_utils.js')).href);
    const calApi = await import(pathToFileURL(path.join(ROOT, 'functions/api/calendar.js')).href);
    const feedApi = await import(pathToFileURL(path.join(ROOT, 'functions/api/calendar-feed.js')).href);
    const lib = await import(pathToFileURL(path.join(ROOT, 'functions/_calendar.js')).href);
    const sql = new DatabaseSync(':memory:');
    sql.exec(`CREATE TABLE users (username TEXT PRIMARY KEY, user_type TEXT, status TEXT);
        CREATE TABLE heartbeats (username TEXT PRIMARY KEY, full_name TEXT, batch_id TEXT, user_type TEXT, current_case TEXT, last_seen TEXT);
        CREATE TABLE case_repository (id INTEGER PRIMARY KEY, case_id TEXT, client_name TEXT, date_of_loss TEXT, sol_bar TEXT, sol_litigation TEXT,
            complaint_filed TEXT, discovery_cutoff TEXT, trial_date TEXT, is_draft INTEGER, owner_username TEXT, updated_at TEXT);
        INSERT INTO users VALUES ('ci', 'Trainee', 'Approved'), ('trainer', 'Admin', 'Approved');`);
    const env = { DB: d1(sql), SESSION_SECRET: 'ci-secret' };
    const tokens = {
        ci: await utils.createSessionToken({ username: 'ci', userType: 'Trainee', fullName: 'CI Trainee', batchId: 'B1' }, env.SESSION_SECRET),
        trainer: await utils.createSessionToken({ username: 'trainer', userType: 'Admin', fullName: 'CI Trainer', batchId: '' }, env.SESSION_SECRET)
    };
    async function call(mod, method, url, body, who = 'ci') {
        sql.prepare(`INSERT INTO heartbeats (username, last_seen) VALUES (?, datetime('now')) ON CONFLICT(username) DO UPDATE SET last_seen = datetime('now')`).run(who);
        const request = new Request(url, { method, headers: { cookie: `lsh_session=${tokens[who]}`, 'content-type': 'application/json' }, body: body == null ? undefined : body });
        return mod['onRequest' + method[0] + method.slice(1).toLowerCase()]({ request, env });
    }
    const B = 'http://cms.test/';
    const api = async (method, q, body, who) => { const r = await call(calApi, method, `${B}api/calendar${q || ''}`, body == null ? null : JSON.stringify(body), who); return { status: r.status, data: await r.json() }; };

    const today = lib.firmToday();
    const mon = addDays(today, 7 - ((wd(today) + 6) % 7));   // next Monday
    const tue = addDays(mon, 1);

    /* ---------- 1. the calendar, with no standing schedule ---------- */
    let r = await api('GET', `?from=${mon}&to=${addDays(mon, 6)}`);
    const th = (r.data.calendars || []).find(c => c.id === 'thorne');
    if (!th || th.name !== 'Atty. Elijah Thorne' || th.separate) fail(`the calendars should include Atty. Elijah Thorne, on the Firm Calendar: ${JSON.stringify(r.data.calendars && r.data.calendars.map(c => c.name))}`);
    if (!lib.FIRM_CALENDAR_IDS.includes('thorne')) fail('Atty. Elijah Thorne should be one of the Firm Calendar\'s calendars');
    if (!th || !/^\d{4}-\d{2}-\d{2}$/.test(th.since || '')) fail(`Atty. Elijah Thorne's calendar should say since when it exists (since: YYYY-MM-DD), for the Docketing check: ${th && th.since}`);
    for (let w = 0; w < 6; w++) {
        const from = addDays(mon, 7 * w), evs = lib.standingEvents(from, addDays(from, 6));
        const his = evs.filter(e => e.calendar === 'thorne' || (e.invite || []).includes('thorne'));
        if (his.length) { fail(`Atty. Elijah Thorne should have no standing schedule (week of ${from}): ${his.map(e => e.title).join(', ')}`); break; }
    }
    // a court date on his calendar: saved on the first press; the same day and time on Atty. Reyes's (busy every Tuesday): a double-booking
    const hearing = { calendar: 'thorne', title: 'Hearing: John Doe v. Robert Smith', type: 'Court Hearing', date: tue, start: '09:00', end: '17:00', caseLabel: 'John Doe', invite: [] };
    r = await api('POST', '', { event: hearing });
    if (r.status !== 200 || !r.data.success || r.data.event.calendar !== 'thorne') fail(`a court date on Atty. Elijah Thorne's calendar should save on the first press: ${r.status} ${JSON.stringify(r.data).slice(0, 300)}`);
    r = await api('POST', '', { event: Object.assign({}, hearing, { calendar: 'reyes', title: 'Hearing on a busy calendar' }) });
    if (r.status !== 409 || !(r.data.conflicts || []).length) fail(`the same time on Atty. Reyes's calendar should still be a double-booking: ${r.status} ${JSON.stringify(r.data).slice(0, 200)}`);

    /* ---------- 2. his subscribe link ---------- */
    const tok = (await api('GET', `?from=${mon}&to=${mon}`)).data.feedToken;
    const res = await call(feedApi, 'GET', `${B}api/calendar-feed?token=${tok}&cal=thorne`), ics = await res.text();
    if (res.status !== 200 || !/X-WR-CALNAME:Elijah Thorne \(LSH training\)/.test(ics) || !/SUMMARY:Hearing: John Doe v\. Robert Smith/.test(ics)) fail(`Atty. Elijah Thorne's link should carry the trainee's hearing, named for him: ${res.status} ${(ics.match(/X-WR-CALNAME:.*/) || [''])[0]}`);

    /* ---------- 3. in the page ---------- */
    await new Promise(res2 => server.listen(0, res2));
    const base = `http://localhost:${server.address().port}/`;
    const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
    async function open(who) {
        const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
        page.on('pageerror', e => fail(`page error (${who}): ${e.message}`));
        page.on('dialog', d => d.accept());
        await page.route(/cdn\.tailwindcss\.com/, r2 => r2.fulfill({ contentType: 'text/javascript', body: `document.head.insertAdjacentHTML('beforeend','<style>.flex{display:flex}.flex-1{flex:1 1 0%}.flex-col{flex-direction:column}.overflow-hidden{overflow:hidden}.overflow-y-auto{overflow-y:auto}.hidden{display:none}</style>')` }));
        await page.route('**/api/**', async route => {
            const u = new URL(route.request().url());
            const j = (o) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(o) });
            if (u.pathname === '/api/calendar' || u.pathname === '/api/calendar-feed') {
                const rq = route.request(); const out = await call(u.pathname === '/api/calendar' ? calApi : feedApi, rq.method(), rq.url(), rq.postData(), who);
                return route.fulfill({ status: out.status, headers: Object.fromEntries(out.headers), body: await out.text() });
            }
            if (u.pathname === '/api/state') return j({ paused: false, locked: false, announcement: { text: 'CI' }, alert: { active: false }, ping: null });
            if (u.pathname === '/api/case-repository') return j({ success: true, cases: [] });
            if (u.pathname === '/api/calendar-google') return j({ success: true, events: [] });
            return j({ success: true });
        });
        const s = who === 'trainer' ? { username: 'trainer', fullName: 'CI Trainer', batchId: '', userType: 'Admin' } : { username: who, fullName: 'CI Trainee', batchId: 'B1', userType: 'Trainee' };
        await page.addInitScript((x) => sessionStorage.setItem('LSH_SESSION_V1', JSON.stringify(x)), s);
        await page.goto(base, { waitUntil: 'load' }); await page.waitForTimeout(1200);
        // the toasts the page shows, as it shows them
        await page.evaluate(() => { const o = window.showToast; window.__toasts = []; window.showToast = function (m, t) { window.__toasts.push([String(m), t]); return typeof o === 'function' ? o.apply(this, arguments) : undefined; }; });
        return page;
    }
    const pageFields = (page) => page.evaluate(() => [document.querySelectorAll('select').length, document.querySelectorAll('[contenteditable="true"]').length]);
    // the case open in the editor: its client and its Attorney field (as a trainee types them on their John Doe file)
    const caseOf = (page, client, attorney) => page.evaluate(([c, a]) => { const n = document.getElementById('client-name-field'); if (n) n.innerText = c; const f = document.getElementById('attorney-field'); if (f) f.value = a; }, [client, attorney]);
    async function newEvent(page, title, date, start, end, type) {
        await page.click('#fc-head button:has-text("+ New event")'); await page.waitForSelector('#fcf-title');
        const picked = await page.evaluate(() => ((document.querySelector('#fc-side .pills .pill.on[onclick*="fcSet(\'calendar\'"]') || {}).textContent || '').trim());
        if (type) await page.evaluate((t) => fcSet('type', t), type);
        await page.fill('#fcf-title', title); await page.dispatchEvent('#fcf-title', 'input');
        await page.fill('#fcf-date', date); await page.dispatchEvent('#fcf-date', 'change'); await page.waitForTimeout(500);
        await page.fill('#fcf-start', start); await page.dispatchEvent('#fcf-start', 'change');
        await page.fill('#fcf-end', end); await page.dispatchEvent('#fcf-end', 'change'); await page.waitForTimeout(200);
        await page.click('#fc-side button:has-text("Add to calendar")'); await page.waitForTimeout(1000);
        return picked;
    }

    // John Doe's case (Attorney: Elijah Thorne): the form picks his calendar, and the hearing saves on the first press
    let page = await open('ci');
    const fieldsBefore = await pageFields(page);
    await caseOf(page, 'John Doe', 'Elijah Thorne');
    await page.click('#tab-calendar'); await page.waitForFunction(() => document.querySelectorAll('#fc-main .ev').length > 3, null, { timeout: 8000 }).catch(() => {});
    if (!/Elijah Thorne/.test(await page.textContent('#fc-rail'))) fail('the Firm Calendar\'s rail should list Atty. Elijah Thorne');
    const hearingDay = addDays(mon, 15);   // a Tuesday two weeks on
    let picked = await newEvent(page, 'Arbitration hearing: John Doe', hearingDay, '09:00', '17:00', 'Court Hearing');
    if (!/Elijah Thorne/.test(picked)) fail(`a new event on John Doe's case (Attorney: Elijah Thorne) should go on his calendar, not ${picked || 'none'}`);
    const saved = sql.prepare(`SELECT * FROM calendar_events WHERE owner_username = 'ci' AND title = 'Arbitration hearing: John Doe'`).get();
    if (!saved || saved.calendar !== 'thorne' || saved.date !== hearingDay || saved.start_time !== '09:00' || String(saved.case_label).toLowerCase() !== 'john doe' || saved.type !== 'Court Hearing')
        fail(`the page should save John Doe's hearing on Atty. Elijah Thorne's calendar, the case linked: ${JSON.stringify(saved && { calendar: saved.calendar, date: saved.date, start: saved.start_time, caseLabel: saved.case_label, type: saved.type })}`);
    let toasts = await page.evaluate(() => window.__toasts.map(t => t[0]));
    if (!toasts.some(t => /Added on Atty\. Elijah Thorne's calendar/.test(t))) fail(`saving should say where it went: ${JSON.stringify(toasts)}`);

    // the 📋 Docketing check on John Doe's case: graded against his calendar, an event saved before it existed still counts
    const since = (th && th.since) || today, savedAt = { before: addDays(since, -1) + ' 23:30:00', after: since + ' 00:00:01' };   // (created_at: D1's datetime('now'), UTC)
    const dk = await page.evaluate(async (at) => {
        const K = window.lshDocket, d = K.usDay, r = await K.check();
        const oc = r.who || {}, today = d('11/01/2026'), before = at.before;
        const ev = (o) => Object.assign({ id: 'e' + Math.random(), title: 'SOL: John Doe', type: 'Deadline', calendar: 'thorne', date: '2027-05-03', caseRef: '', caseLabel: 'John Doe', createdAt: at.after }, o);
        const sol = (e) => { const x = K.grade({ dol: d('05/03/2025'), sol: d('05/03/2027') }, [e], oc, today).rows.find(y => y.key === 'sol') || {}; return { score: x.score, fb: x.feedback || '' }; };
        return { who: { attyCal: oc.attyCal, attyName: oc.attyName, attySince: oc.attySince }, on: sol(ev({})), elsewhere: sol(ev({ calendar: 'reyes' })), earlier: sol(ev({ calendar: 'reyes', createdAt: before })) };
    }, savedAt);
    if (dk.who.attyCal !== 'thorne' || dk.who.attySince !== (th && th.since)) fail(`the Docketing check on John Doe's case should grade against Atty. Elijah Thorne's calendar, and know since when it exists: ${JSON.stringify(dk.who)}`);
    if (dk.on.score !== 5 || !/✓ on the attorney's calendar/.test(dk.on.fb)) fail(`a John Doe date on his calendar should score 5, on the attorney's calendar: ${JSON.stringify(dk.on)}`);
    if (dk.elsewhere.score !== 4 || !/not on the case attorney's calendar \(Atty\. Elijah Thorne\)/.test(dk.elsewhere.fb)) fail(`a John Doe date saved on another calendar since his was added should lose the attorney's-calendar point: ${JSON.stringify(dk.elsewhere)}`);
    if (dk.earlier.score !== 5 || !/counted as on the attorney's calendar \(saved before Atty\. Elijah Thorne's calendar was added\)/.test(dk.earlier.fb)) fail(`a John Doe date saved before his calendar was added should still count as on it: ${JSON.stringify(dk.earlier)}`);

    // a case of Atty. Marcus Reyes's: a time his standing schedule has is refused, and the page says so
    await page.evaluate(() => fcClose && fcClose());
    await caseOf(page, 'Maria Santos', 'Atty. Marcus Reyes');
    await page.evaluate(() => { window.__toasts = []; });
    const busy = lib.standingEvents(hearingDay, hearingDay).find(e => e.calendar === 'reyes' && !e.allDay);
    picked = await newEvent(page, 'Callback: Maria Santos', hearingDay, busy.start, busy.end, 'Phone Call');
    if (!/Marcus Reyes/.test(picked)) fail(`a case of Atty. Reyes's should still schedule on his calendar (${picked || 'none'})`);
    if (sql.prepare(`SELECT COUNT(*) AS n FROM calendar_events WHERE title = 'Callback: Maria Santos'`).get().n) fail('a clash with the attorney\'s standing schedule was saved without Book it anyway');
    toasts = await page.evaluate(() => window.__toasts.map(t => t[0]));
    const clashBox = await page.evaluate(() => ([...document.querySelectorAll('#fc-side .avail.bad')].find(x => /Double-booking/.test(x.textContent)) || {}).textContent || '');
    if (!toasts.some(t => /Not saved yet: that time is already booked \(Atty\. Marcus Reyes\)/.test(t))) fail(`a refused save should say so in a toast, not only in the clash box: ${JSON.stringify(toasts)}`);
    if (!clashBox.includes(busy.title) || !(await page.locator('#fc-side button:has-text("Book it anyway")').count())) fail(`the clash box should name the standing event and offer Book it anyway: ${clashBox.slice(0, 200)}`);
    if ((await pageFields(page)).join() !== fieldsBefore.join()) fail(`the calendar added a select or contenteditable to the page (${fieldsBefore} → ${await pageFields(page)}); the case editor saves those by position`);
    await browser.close(); server.close();

    if (failures.length) { console.log(`\n${failures.length} failure(s):`); failures.forEach((m, i) => console.log(`${i + 1}. ${m}`)); process.exit(1); }
    console.log('Atty. Elijah Thorne\'s calendar test passed (on the Firm Calendar with no standing schedule, so John Doe\'s court dates save on the first press; his own link; John Doe\'s case schedules on his calendar; the Docketing check grades against it, and counts what was saved before it existed; a refused save on a busy attorney\'s calendar says so).');
})().catch(e => { console.error(e); process.exit(1); });
