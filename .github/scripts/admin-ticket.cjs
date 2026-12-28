// A trainer's ticket decides who the tab is: never the trainee this browser was signed in as before.
//
// Trainers test as trainees in the same browser, then open CaseWorX from the LSH Training Portal as
// themselves. The Portal sends an administrator's ticket ({r:"a", n:<their name>, u, p:"cms", j}); the
// course Workers send {r:"a", n:"", p:"tool"} (the Master Account). Either way the tab must end up signed
// in as that trainer — or, when the ticket is refused (used once already, the trainer's account suspended),
// signed out with the reason on screen. It used to carry on silently as the trainee whose cookie or
// sessionStorage was still in the browser: the refused ticket's notice was shown only when the tab had no
// session, and a tab with none asked /api/session, which answered with the old trainee.
//
// Checks (in a browser, the real portal-login, session, heartbeat and logout APIs on SQLite):
//   (a) a browser signed in as a trainee, then an admin ticket: a new tab, the same tab (the trainee's
//       sessionStorage still there) and a slow sign-in (the /api/session answer first): the trainer, in
//       the tab and in the cookie, and still the trainer a few heartbeats later;
//   (b) the same with the admin ticket refused (used once already; the trainer suspended): no session in
//       the tab, the trainee's cookie gone, the reason shown;
//   (c) the Portal's form (n set, p:"cms") and the course form (n:"", p:"tool", the Master Account);
//   (d) an admin ticket with no session before it still signs the trainer in;
//   and a tab the trainer left in 👁 Trainee view opens as the trainer.
// Usage: node .github/scripts/admin-ticket.cjs   (from the repository root; needs `npm i playwright`, Node 22.13+)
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
    return { prepare(sql) {
        const make = (args) => ({ bind: (...a) => make(a),
            async run() { const r = db.prepare(sql).run(...args); return { success: true, meta: { changes: r.changes } }; },
            async first() { const r = db.prepare(sql).get(...args); return r === undefined ? null : { ...r }; },
            async all() { return { results: db.prepare(sql).all(...args).map(r => ({ ...r })) }; } });
        return make([]);
    } };
}
const failures = []; const fail = (m) => failures.push(m);
const SECRET = 'ci-portal-sso-secret';
const enc = new TextEncoder();
const b64url = (bytes) => Buffer.from(bytes).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function mint(claims, { exp = Date.now() + 5 * 60 * 1000 } = {}) {
    const payload = b64url(enc.encode(JSON.stringify({ ...claims, exp })));
    const key = await crypto.subtle.importKey('raw', enc.encode('portal-sso:' + SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return `${payload}.${b64url(new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(payload))))}`;
}
const traineeTicket = () => mint({ first: 'Tia', last: 'Trainee', b: 'B300926', p: 'cms' });
let jn = 0;
// the Portal's form (functions/api/launch.js) and the course Workers' (/api/auth/tool-ticket)
const FORMS = {
    'the Portal\'s admin ticket': { claims: () => ({ r: 'a', n: 'Lei A', u: '7', p: 'cms', j: 'j' + (++jn) }), username: 'trainer-lei-a', fullName: 'Lei A' },
    'a course\'s admin ticket': { claims: () => ({ r: 'a', n: '', p: 'tool', j: 'j' + (++jn) }), username: 'LSHADMIN123' }
};

(async () => {
    const imp = (f) => import(pathToFileURL(path.join(ROOT, f)).href);
    const [portalLogin, hbApi, sessionApi, logoutApi] = await Promise.all(['functions/api/portal-login.js', 'functions/api/heartbeat.js', 'functions/api/session.js', 'functions/api/logout.js'].map(imp));
    const sql = new DatabaseSync(':memory:');
    sql.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, first_name TEXT, mi TEXT, last_name TEXT, suffix TEXT, email TEXT, user_type TEXT, batch_id TEXT, username TEXT UNIQUE, password TEXT, status TEXT, training_start_date TEXT, created_at TEXT DEFAULT (datetime('now')));
        CREATE TABLE heartbeats (username TEXT PRIMARY KEY, full_name TEXT, batch_id TEXT, user_type TEXT, current_case TEXT, last_seen TEXT);
        CREATE TABLE deleted_users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL, user_type TEXT, batch_id TEXT, email TEXT, full_name TEXT, deleted_by TEXT, deleted_at TEXT NOT NULL);
        CREATE TABLE batch_id_counter (user_type TEXT PRIMARY KEY, value INTEGER NOT NULL DEFAULT 0);
        CREATE TABLE activity_log (id INTEGER PRIMARY KEY AUTOINCREMENT, actor_username TEXT, actor_batch TEXT, action TEXT, details TEXT, created_at TEXT DEFAULT (datetime('now')));
        INSERT INTO users (first_name, last_name, email, user_type, batch_id, username, password, status) VALUES ('Tia', 'Trainee', 't@x.io', 'Trainee', 'B300926', 'tia', 'disabled:x', 'Approved');`);
    const env = { DB: d1(sql), SESSION_SECRET: 'ci-secret', MASTER_ADMIN_PASSWORD: 'ci-master-pass', PORTAL_SSO_SECRET: SECRET };
    const usedUp = async (t) => { await portalLogin.onRequestPost({ request: new Request('http://x/api/portal-login', { method: 'POST', body: JSON.stringify({ ticket: t }) }), env }); return t; };

    await new Promise(res => server.listen(0, res));
    const base = `http://localhost:${server.address().port}/`;
    const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
    const sleep = (ms) => new Promise(r => setTimeout(r, ms));
    // slow.signIn: the ticket's answer held back, so /api/session (the old cookie's account) answers first
    const bridge = (ctx, slow) => async (route) => {
        const req = route.request(), u = new URL(req.url()), m = req.method();
        const headers = await req.allHeaders();
        const j = (o, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(o) });
        const real = (method) => new Request('http://x' + u.pathname + u.search, { method, headers: { Cookie: headers['cookie'] || '', 'X-LSH-As': headers['x-lsh-as'] || '' }, body: method === 'POST' ? req.postData() : undefined });
        const send = async (res) => {
            const set = res.headers.get('set-cookie') || '';
            if (/lsh_session=/.test(set)) {
                const token = (set.match(/lsh_session=([^;]*)/) || [])[1];
                if (token && !/Max-Age=0|Expires=Thu, 01 Jan 1970/i.test(set)) await ctx.addCookies([{ name: 'lsh_session', value: token, domain: 'localhost', path: '/' }]);
                else await ctx.clearCookies({ name: 'lsh_session' });
            }
            return route.fulfill({ status: res.status, contentType: 'application/json', body: await res.text() });
        };
        if (u.pathname === '/api/portal-login' && m === 'GET') return send(await portalLogin.onRequestGet({ env }));
        if (u.pathname === '/api/portal-login' && m === 'POST') { if (slow && slow.signIn) await sleep(slow.signIn); return send(await portalLogin.onRequestPost({ request: real('POST'), env })); }
        if (u.pathname === '/api/session') return send(await sessionApi.onRequestGet({ request: real('GET'), env }));
        if (u.pathname === '/api/logout') return send(await logoutApi.onRequestPost({ request: real('POST'), env }));
        if (u.pathname === '/api/heartbeat') return send(await hbApi.onRequestPost({ request: real('POST'), env }));
        if (u.pathname === '/api/state') return j({ paused: false, locked: false, announcement: { text: '' }, alert: { active: false }, ping: null });
        if (u.pathname === '/api/case-repository') return j({ success: true, cases: [] });
        if (u.pathname === '/api/login') return j({ success: false, error: 'CI stops here.' }, 401);
        return j({ success: true, users: [], cases: [], results: [], entries: [], events: [], files: [], photos: [], logs: [] });
    };
    const open = async (ctx, page, query) => {
        await page.goto(base + query, { waitUntil: 'load' });
        await page.waitForTimeout(2500);
    };
    const newTab = async (ctx, errors) => {
        const page = await ctx.newPage();
        page.on('pageerror', e => errors.push(e.message));
        page.on('dialog', d => d.accept());
        await page.route('**/api/**', bridge(ctx, ctx._slow));
        await page.route(/cdn\.tailwindcss\.com|html2pdf/, rr => rr.fulfill({ contentType: 'text/javascript', body: '' }));
        await page.route(/cm-training-activity\.pages\.dev/, rr => rr.request().resourceType() === 'document' ? rr.fulfill({ contentType: 'text/html', body: '<p>Portal</p>' }) : rr.abort());
        return page;
    };
    // A browser a trainer has just used as a trainee: signed in as Tia, in a tab and in the cookie.
    const asTrainee = async (slow) => {
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
        ctx._slow = slow; const errors = [];
        const page = await newTab(ctx, errors);
        await open(ctx, page, '?ticket=' + encodeURIComponent(await traineeTicket()));
        const s = await tabSession(page);
        if (!s || s.username !== 'tia') fail(`setup: the trainee's ticket didn't sign Tia in (${JSON.stringify(s)})`);
        return { ctx, page, errors };
    };
    const tabSession = (page) => page.evaluate(() => { try { return JSON.parse(sessionStorage.getItem('LSH_SESSION_V1') || 'null'); } catch (e) { return null; } }).catch(() => null);
    // who the browser's cookie is: what a tab opened later would carry on as
    const cookieIs = async (page) => page.evaluate(() => fetch('/api/session', { credentials: 'include' }).then(r => r.json()).then(d => (d && d.user && d.user.username) || null).catch(() => null));
    const footer = (page) => page.evaluate(() => (document.getElementById('session-footer') || {}).innerText || '');
    const notice = (page) => page.evaluate(() => { const o = document.getElementById('portal-only-overlay'); return o ? o.innerText : ''; });

    // (a), (c): the trainer, whatever the browser held before
    const WAYS = [['a new tab', false], ['the same tab (the trainee\'s sessionStorage still there)', true], ['a new tab, the sign-in slower than /api/session', false, { signIn: 1200 }], ['the same tab, the sign-in slow', true, { signIn: 1200 }]];
    for (const [form, f] of Object.entries(FORMS)) {
        for (const [way, sameTab, slow] of WAYS) {
            const what = `${form}, ${way}`;
            const { ctx, page, errors } = await asTrainee(slow);
            const tab = sameTab ? page : await newTab(ctx, errors);
            await open(ctx, tab, '?ticket=' + encodeURIComponent(await mint(f.claims())) + '&library=1');
            if (slow) await tab.waitForTimeout(1500);
            let s = await tabSession(tab);
            if (!s || s.userType !== 'Admin' || s.username !== f.username) fail(`${what}: the tab should be the trainer (${f.username}), not ${JSON.stringify(s)}`);
            if (await tab.evaluate(() => (getSession() || {}).userType) !== 'Admin') fail(`${what}: the page shows the trainer as ${await tab.evaluate(() => JSON.stringify(getSession()))}`);
            if (f.fullName && !(await footer(tab)).includes(f.fullName)) fail(`${what}: the sidebar should say ${f.fullName} (${JSON.stringify(await footer(tab))})`);
            if (/Tia Trainee/.test(await footer(tab))) fail(`${what}: the sidebar still names the trainee`);
            const c = await cookieIs(tab);
            if (c !== f.username) fail(`${what}: the browser's cookie should be the trainer's, not ${c}`);
            await tab.evaluate(() => window.sendHeartbeat && sendHeartbeat());
            await tab.waitForTimeout(600);
            s = await tabSession(tab);
            if (!s || s.username !== f.username) fail(`${what}: after a heartbeat the tab is ${JSON.stringify(s)}, not the trainer`);
            await tab.reload({ waitUntil: 'load' }); await tab.waitForTimeout(1500);
            s = await tabSession(tab);
            if (!s || s.username !== f.username) fail(`${what}: after a reload the tab is ${JSON.stringify(s)}, not the trainer`);
            if (errors.length) fail(`${what}: the page errored (${errors.slice(0, 2).join(' · ')})`);
            await ctx.close();
        }
    }

    // the trainer's own 👁 Trainee view, left on in the tab the Portal's link opens in: the ticket decides, so a trainer
    {
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } }); const errors = [];
        const page = await newTab(ctx, errors);
        await open(ctx, page, '?ticket=' + encodeURIComponent(await mint(FORMS['the Portal\'s admin ticket'].claims())));
        await page.evaluate(() => sessionStorage.setItem('LSH_TRAINEE_VIEW_V1', '1'));
        await open(ctx, page, '?ticket=' + encodeURIComponent(await mint(FORMS['the Portal\'s admin ticket'].claims())));
        const v = await page.evaluate(() => getSession());
        if (!v || v.userType !== 'Admin' || v.traineeView) fail(`an admin ticket in a tab left in 👁 Trainee view should open as the trainer (${JSON.stringify(v)})`);
        if (errors.length) fail(`trainee view: the page errored (${errors.slice(0, 2).join(' · ')})`);
        await ctx.close();
    }

    // (b): the admin ticket refused. Never the trainee: signed out (the cookie too), and the reason on screen.
    sql.exec(`INSERT INTO users (first_name, last_name, email, user_type, batch_id, username, password, status) VALUES ('Sus', 'Pended', 's@x.io', 'Admin', NULL, 'trainer-sus-pended', 'disabled:x', 'Suspended')`);
    const REFUSED = [
        ['used once already', async () => usedUp(await mint(FORMS['the Portal\'s admin ticket'].claims())), /already used/i],
        ['the course form, used once already', async () => usedUp(await mint(FORMS['a course\'s admin ticket'].claims())), /already used/i],
        ['the trainer suspended', () => mint({ r: 'a', n: 'Sus Pended', p: 'cms', j: 'j' + (++jn) }), /temporarily revoked/i]
    ];
    for (const [why, ticketFor, says] of REFUSED) {
        for (const [way, sameTab, slow] of WAYS) {
            const what = `an admin ticket refused (${why}), ${way}`;
            const { ctx, page, errors } = await asTrainee(slow);
            const tab = sameTab ? page : await newTab(ctx, errors);
            await open(ctx, tab, '?ticket=' + encodeURIComponent(await ticketFor()));
            if (slow) await tab.waitForTimeout(1500);
            const s = await tabSession(tab);
            if (s) fail(`${what}: the tab carried on as ${JSON.stringify(s)}`);
            if (/Tia Trainee/.test(await footer(tab))) fail(`${what}: the sidebar still names the trainee`);
            const n = await notice(tab);
            if (!says.test(n)) fail(`${what}: the reason should be on screen (${JSON.stringify(n.slice(0, 160))})`);
            const c = await cookieIs(tab);
            if (c) fail(`${what}: the browser is still signed in as ${c}`);
            if (errors.length) fail(`${what}: the page errored (${errors.slice(0, 2).join(' · ')})`);
            await ctx.close();
        }
    }

    // (d): no session before it
    for (const [form, f] of Object.entries(FORMS)) {
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } }); const errors = [];
        const page = await newTab(ctx, errors);
        await open(ctx, page, '?ticket=' + encodeURIComponent(await mint(f.claims())));
        const s = await tabSession(page);
        if (!s || s.userType !== 'Admin' || s.username !== f.username) fail(`${form}, no session before it: should sign the trainer in (${JSON.stringify(s)})`);
        if (await notice(page)) fail(`${form}, no session before it: a notice is still up`);
        if (errors.length) fail(`${form}, no session before it: the page errored (${errors.slice(0, 2).join(' · ')})`);
        await ctx.close();
    }

    await browser.close(); server.close();
    if (failures.length) { console.error(failures.map((m, i) => `${i + 1}. ${m}`).join('\n')); process.exit(1); }
    console.log('An admin ticket decides who the tab is: the trainer (Portal and course forms, new tab, same tab, slow sign-in, no session before), or, refused, signed out with the reason; never the trainee from before.');
    process.exit(0);
})().catch(e => { console.error(e); failures.forEach((f, i) => console.log(`${i + 1}. ${f}`)); process.exit(1); });
