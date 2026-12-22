// /api/course-cases: the Case Management Training course reads each trainee's John Doe case file to grade it, server to
// server, with the Portal's system ticket. Checks that a good system ticket ({r:"s", p:"course-cases"}) gets the right
// trainee's John Doe cases (the client's name in any order and format, or their work on the library's John Doe file
// newest first, three at most) and nobody else's; that a trainee's or an administrator's ticket, another tool's
// system ticket, a bad signature, an expired ticket or none at all is refused (401); that the trainee is found the way
// sign-in finds them (declined registrations set aside, the Batch ID, an account sign-in made from a ticket; two
// accounts it can't tell apart are "ambiguous", never guessed); that an unknown trainee is found:false; that more than
// 200 trainees is refused (400); that no CORS header or cookie is sent; and that nothing at all is written to the
// database. Then the same with no PORTAL_SSO_SECRET, where the Portal checks the ticket (stubbed).
// Usage: node .github/scripts/course-cases.cjs   (from the repository root; Node 22.13+)
const { DatabaseSync } = require('node:sqlite');
const crypto = require('crypto'); const path = require('path'); const { pathToFileURL } = require('url');
const ROOT = process.cwd();
const writes = [];
function d1(db) {
    const prepare = (sql) => {
        if (!/^\s*(SELECT|WITH)\b/i.test(sql)) writes.push(sql.trim().slice(0, 80));
        const make = (args) => ({ bind: (...a) => make(a),
            async run() { const r = db.prepare(sql).run(...args); return { success: true, meta: { changes: r.changes } }; },
            async first() { const r = db.prepare(sql).get(...args); return r === undefined ? null : { ...r }; },
            async all() { return { results: db.prepare(sql).all(...args).map(r => ({ ...r })) }; } });
        return make([]);
    };
    return { prepare, batch: (stmts) => Promise.all(stmts.map(s => s.all())) };
}
const failures = []; const fail = (m) => failures.push(m);
const SECRET = 'ci-portal-secret';
const b64u = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function ticket(payload, secret = SECRET) {
    const p = b64u(JSON.stringify(payload));
    return p + '.' + b64u(crypto.createHmac('sha256', 'portal-sso:' + secret).update(p).digest());
}
const soon = () => Date.now() + 5 * 60 * 1000;
const sys = (extra = {}) => ticket({ r: 's', p: 'course-cases', exp: soon(), j: crypto.randomUUID(), ...extra });

(async () => {
    const api = await import(pathToFileURL(path.join(ROOT, 'functions/api/course-cases.js')).href);
    const sql = new DatabaseSync(':memory:');
    sql.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, first_name TEXT, mi TEXT, last_name TEXT, suffix TEXT, email TEXT, user_type TEXT, batch_id TEXT, username TEXT UNIQUE, password TEXT, status TEXT, training_start_date TEXT, created_at TEXT DEFAULT (datetime('now')));
        CREATE TABLE case_repository (id INTEGER PRIMARY KEY AUTOINCREMENT, case_id TEXT, client_name TEXT, phase TEXT, is_draft INTEGER DEFAULT 0, owner_username TEXT, owner_batch_id TEXT, content TEXT, updated_at TEXT, created_at TEXT);
        CREATE TABLE activity_log (id INTEGER PRIMARY KEY AUTOINCREMENT, actor_username TEXT, action TEXT);
        CREATE TABLE heartbeats (username TEXT PRIMARY KEY, last_seen TEXT);
        INSERT INTO users (first_name, mi, last_name, user_type, batch_id, username, status) VALUES ('Jana', 'P', 'Reyes', 'Trainee', 'B300926', 'jana', 'Approved');
        INSERT INTO users (first_name, last_name, user_type, batch_id, username, status) VALUES ('Ken', 'Other', 'Trainee', 'B300926', 'ken', 'Approved');
        INSERT INTO users (first_name, last_name, user_type, batch_id, username, status) VALUES ('Dee', 'Double', 'Trainee', 'B300926', 'dee_old', 'Rejected');
        INSERT INTO users (first_name, last_name, user_type, batch_id, username, status) VALUES ('Dee', 'Double', 'Trainee', 'B300926', 'dee', 'Approved');
        INSERT INTO users (first_name, last_name, user_type, batch_id, username, status) VALUES ('Bea', 'Batch', 'Trainee', 'B300926', 'bea_sep', 'Approved');
        INSERT INTO users (first_name, last_name, user_type, batch_id, username, status) VALUES ('Bea', 'Batch', 'Trainee', 'B011026', 'bea_oct', 'Approved');
        INSERT INTO users (first_name, last_name, user_type, batch_id, username, status) VALUES ('Sam', 'Same', 'Trainee', 'B300926', 'sam1', 'Approved');
        INSERT INTO users (first_name, last_name, user_type, batch_id, username, status) VALUES ('Sam', 'Same', 'Trainee', 'B300926', 'sam2', 'Approved');
        INSERT INTO users (first_name, last_name, user_type, batch_id, username, status) VALUES ('Gia', 'Guest', 'Trainee', 'B300926', 'guest-gia-guest--b300926', 'Approved');
        INSERT INTO users (first_name, last_name, user_type, batch_id, username, status) VALUES ('Ada', 'Admin', 'Admin', 'A1', 'ada', 'Approved');`);
    const c = (owner, client, updated, extra = {}) => sql.prepare(`INSERT INTO case_repository (case_id, client_name, phase, is_draft, owner_username, content, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
        .run(extra.caseId === undefined ? 'LSH-2026-MVA-' + Math.floor(Math.random() * 1e6) : extra.caseId, client, extra.phase || 'INTAKE', extra.draft ? 1 : 0, owner, extra.raw || JSON.stringify({ dateOfLoss: '02/06/2026', ...(extra.content || {}) }), updated).lastInsertRowid;
    const idOld = c('jana', 'John Doe', '2026-11-01 08:00:00');
    const idC = c('jana', 'Doe John', '2026-12-01 08:00:00');
    const idA = c('jana', 'Doe, John', '2026-12-20 09:00:00', { draft: true });
    const idB = c('jana', 'JOHN A. DOE JR.', '2026-12-21 09:00:00', { caseId: '' });
    const idLib = c('jana', 'John Doe', '2026-12-19 09:00:00', { content: { trainingLibraryId: 'MC-53' } });   // work on a library file saved before its rename: not the course case
    c('jana', 'Johnson Doerr', '2026-12-22 09:00:00');                // not John Doe (words, not letters)
    c('jana', 'Mary Smith', '2026-12-22 10:00:00');
    c('jana', 'Jane Doe', '2026-12-22 11:00:00');
    const idKen = c('ken', 'john doe', '2026-12-18 09:00:00', { raw: 'not json' });
    const idTypo = c('jana', 'Jon Do', '2026-10-01 09:00:00', { caseId: 'LSH-2026-MVA-111111' });   // her John Doe case, the name mistyped: found by its pasted Case ID
    const idDee = c('dee', 'John Doe', '2026-12-10 09:00:00'); c('dee_old', 'John Doe', '2026-12-11 09:00:00');
    const idBea = c('bea_oct', 'John Doe', '2026-12-12 09:00:00'); c('bea_sep', 'John Doe', '2026-12-13 09:00:00');
    const idGia = c('guest-gia-guest--b300926', 'Doe John', '2026-12-14 09:00:00');
    c('sam1', 'John Doe', '2026-12-14 09:00:00'); c('ada', 'John Doe', '2026-12-15 09:00:00');
    const snapshot = () => ['users', 'case_repository', 'activity_log', 'heartbeats'].map(t => JSON.stringify(sql.prepare(`SELECT * FROM ${t} ORDER BY rowid`).all())).join('|');
    const before = snapshot();
    const env = { DB: d1(sql), PORTAL_SSO_SECRET: SECRET, SESSION_SECRET: 's' };
    globalThis.fetch = async () => { throw new Error('the Portal should not be asked while PORTAL_SSO_SECRET is set'); };

    const call = async (auth, body, e = env) => {
        const headers = { 'Content-Type': 'application/json' };
        if (auth !== null) headers.Authorization = 'Bearer ' + auth;
        const r = await api.onRequestPost({ request: new Request('https://cms.example/api/course-cases', { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) }), env: e });
        return { status: r.status, headers: r.headers, data: await r.json().catch(() => ({})) };
    };
    const trainees = [
        { key: 'k-jana', first: 'jana', last: 'REYES', batch: 'B300926', u: 'portal-17' },
        { key: 'k-ken', first: 'Ken', last: 'Other', batch: '' },
        { key: 'k-dee', first: 'Dee', last: 'Double', batch: 'B300926' },
        { key: 'k-bea', first: 'Bea', last: 'Batch', batch: 'B011026' },
        { key: 'k-sam', first: 'Sam', last: 'Same', batch: 'B300926' },
        { key: 'k-gia', first: 'Gia', last: 'Guest', batch: 'B300926' },
        { key: 'k-nobody', first: 'No', last: 'Body', batch: 'B300926' },
        { key: 'k-ada', first: 'Ada', last: 'Admin', batch: '' }
    ];
    // a pasted Case ID: the trainee's own case comes first (pasted); someone else's is never read out
    {
        const p = await call(sys(), { trainees: [
            { key: 'p-jana', first: 'Jana', last: 'Reyes', batch: 'B300926', caseId: ' lsh-2026-mva-111111 ' },
            { key: 'p-ken', first: 'Ken', last: 'Other', batch: '', caseId: 'LSH-2026-MVA-111111' }] });
        const pj = (p.data.results || []).find(x => x.key === 'p-jana'), pk = (p.data.results || []).find(x => x.key === 'p-ken');
        if (!pj || !pj.pastedFound || pj.pastedCaseId !== 'LSH-2026-MVA-111111' || !pj.cases[0] || pj.cases[0].id !== Number(idTypo) || pj.cases[0].pasted !== true) fail(`a trainee's own pasted Case ID should come first: ${JSON.stringify(pj && { ...pj, cases: pj.cases.map(x => [x.id, x.pasted]) })}`);
        if (!pk || pk.pastedFound !== false || pk.cases.some(x => x.id === Number(idTypo))) fail(`someone else's pasted Case ID should never be read out: ${JSON.stringify(pk && { ...pk, cases: pk.cases.map(x => x.id) })}`);
    }
    let r = await call(sys(), { trainees });
    const by = {}; (r.data.results || []).forEach(x => { by[x.key] = x; });
    if (r.status !== 200 || !r.data.success || typeof r.data.at !== 'number' || r.data.results.length !== trainees.length) fail(`a good system ticket should be answered (${r.status} ${JSON.stringify(r.data).slice(0, 300)})`);
    else {
        const j = by['k-jana'];
        const ids = j.cases.map(x => x.id);
        if (!j.found || j.username !== 'jana' || j.why !== null || JSON.stringify(ids) !== JSON.stringify([idB, idA, idC].map(Number))) fail(`Jana's three newest John Doe cases (any order of the name), and nothing else: ${JSON.stringify(ids)} ${JSON.stringify({ ...j, cases: undefined })}`);
        if (ids.includes(Number(idOld))) fail('a fourth, older John Doe case should be left out');
        const b = j.cases[0], a = j.cases[1];
        if (b.caseId !== null || b.clientName !== 'JOHN A. DOE JR.' || b.isDraft !== false || b.phase !== 'INTAKE' || b.updatedAt !== '2026-12-21 09:00:00' || b.content.dateOfLoss !== '02/06/2026') fail(`a case's fields: ${JSON.stringify(b)}`);
        if (!b.fields || b.fields.dateOfLoss !== '02/06/2026' || !Array.isArray(b.fields.notes)) fail(`each case should carry its fields read back by name: ${JSON.stringify(b.fields)}`);
        if (a.isDraft !== true || a.caseId === null) fail(`a draft should say so: ${JSON.stringify(a)}`);
        if (ids.includes(Number(idLib))) fail('her work on a Training Library file should be left out, even when its client is still called John Doe');
        const k = by['k-ken'];
        if (!k.found || k.cases.length !== 1 || k.cases[0].id !== Number(idKen) || JSON.stringify(k.cases[0].content) !== '{}') fail(`Ken's own case only (content that isn't JSON comes back as {}): ${JSON.stringify(k)}`);
        if (by['k-dee'].username !== 'dee' || JSON.stringify(by['k-dee'].cases.map(x => x.id)) !== JSON.stringify([Number(idDee)])) fail(`a declined registration should be set aside, as sign-in does: ${JSON.stringify(by['k-dee'])}`);
        if (by['k-bea'].username !== 'bea_oct' || by['k-bea'].cases[0].id !== Number(idBea)) fail(`the Batch ID should pick the account: ${JSON.stringify(by['k-bea'])}`);
        if (by['k-sam'].found || by['k-sam'].why !== 'ambiguous' || by['k-sam'].cases.length) fail(`two accounts it can't tell apart should be "ambiguous": ${JSON.stringify(by['k-sam'])}`);
        if (by['k-gia'].username !== 'guest-gia-guest--b300926' || by['k-gia'].cases[0].id !== Number(idGia)) fail(`the account sign-in made from a ticket should be found: ${JSON.stringify(by['k-gia'])}`);
        if (by['k-nobody'].found !== false || by['k-nobody'].why !== 'no-account' || by['k-nobody'].username !== null) fail(`an unknown trainee should be found:false: ${JSON.stringify(by['k-nobody'])}`);
        if (by['k-ada'].found) fail(`an Admin account is not a trainee's: ${JSON.stringify(by['k-ada'])}`);
    }
    if (r.headers.get('access-control-allow-origin') || r.headers.get('set-cookie')) fail('no CORS header and no cookie: it is server to server');

    // refused
    const refusals = {
        'a trainee\'s ticket': ticket({ first: 'Jana', last: 'Reyes', b: 'B300926', exp: soon() }),
        'an administrator\'s ticket': ticket({ r: 'a', n: 'Coach Ana', exp: soon() }),
        'another tool\'s system ticket': sys({ p: 'call-results' }),
        'a bad signature': ticket({ r: 's', p: 'course-cases', exp: soon() }, 'another-secret'),
        'an expired ticket': ticket({ r: 's', p: 'course-cases', exp: Date.now() - 1000 }),
        'a ticket dated too far ahead': ticket({ r: 's', p: 'course-cases', exp: Date.now() + 60 * 60 * 1000 }),
        'an altered ticket': (() => { const t = sys().split('.'); return b64u(JSON.stringify({ r: 's', p: 'course-cases', exp: soon() + 1 })) + '.' + t[1]; })(),
        'nonsense': 'abc',
        'no ticket': null
    };
    for (const [what, t] of Object.entries(refusals)) {
        r = await call(t, { trainees });
        if (r.status !== 401 || r.data.success !== false || !r.data.code || !r.data.error || r.data.results) fail(`${what} should be refused with 401 {success:false, code, error}: ${r.status} ${JSON.stringify(r.data).slice(0, 200)}`);
    }
    r = await call(sys(), { trainees: Array.from({ length: 201 }, (_, i) => ({ key: 'k' + i, first: 'A', last: 'B' + i })) });
    if (r.status !== 400 || r.data.code !== 'too-many') fail(`more than 200 trainees should be refused with 400: ${r.status} ${JSON.stringify(r.data)}`);
    r = await call(sys(), { trainees: Array.from({ length: 200 }, (_, i) => ({ key: 'k' + i, first: 'Jana', last: 'Reyes', batch: 'B300926' })) });
    if (r.status !== 200 || r.data.results.length !== 200 || r.data.results[199].cases.length !== 3) fail(`200 trainees should be answered: ${r.status}`);
    r = await call(sys(), 'not json');
    if (r.status !== 400) fail(`a bad body should be refused with 400: ${r.status}`);
    r = await call(sys(), { trainees: [] });
    if (r.status !== 200 || r.data.results.length !== 0) fail(`no trainees: an empty answer (${r.status})`);

    // no PORTAL_SSO_SECRET: the Portal checks the ticket (stubbed), and says it's a system ticket
    const answers = { sysT: { ok: true, system: true }, sysOther: { ok: true, system: true, p: 'call-results' }, trainee: { ok: true, first: 'Jana', last: 'Reyes', batch: 'B300926' }, admin: { ok: true, admin: true }, bad: { ok: false, code: 'signature' } };
    globalThis.fetch = async (url, init) => {
        if (!String(url).includes('/api/verify-ticket')) throw new Error('unexpected fetch ' + url);
        const a = answers[JSON.parse(init.body).ticket];
        return new Response(JSON.stringify(a || { ok: false, code: 'format' }), { status: a && a.ok ? 200 : 401, headers: { 'Content-Type': 'application/json' } });
    };
    const viaPortal = { DB: env.DB };
    r = await call('sysT', { trainees: [trainees[0]] }, viaPortal);
    if (r.status !== 200 || r.data.results[0].cases.length !== 3) fail(`with no secret here, the Portal's word on a system ticket should do (${r.status} ${JSON.stringify(r.data).slice(0, 200)})`);
    for (const t of ['sysOther', 'trainee', 'admin', 'bad']) {
        r = await call(t, { trainees: [trainees[0]] }, viaPortal);
        if (r.status !== 401) fail(`with no secret here, the Portal's "${t}" should be refused (${r.status})`);
    }
    globalThis.fetch = async () => { throw new Error('down'); };
    r = await call('sysT', { trainees: [trainees[0]] }, viaPortal);
    if (r.status !== 503 || r.data.code !== 'unreachable') fail(`the Portal not answering is "try again", not a refusal (${r.status} ${JSON.stringify(r.data)})`);

    if (writes.length) fail('nothing may be written: ' + JSON.stringify(writes));
    if (snapshot() !== before) fail('the database changed');

    if (failures.length) { console.error('Course cases FAILED:\n- ' + failures.join('\n- ')); process.exit(1); }
    console.log('Course cases: the system ticket reads each trainee\'s John Doe cases (newest three, found as sign-in finds them); every other ticket is refused; nothing is written.');
})().catch(e => { console.error(e); process.exit(1); });
