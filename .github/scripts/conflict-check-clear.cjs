// John Doe's Conflict Check comes back clear in CaseWorX, in a browser.
// The Case Management course's own file is John Doe v. Robert Smith, and on Day 1 trainees search CaseWorX
// for every one of its parties before the matter is opened. The right answer is "clear", so the search bar
// and the Case Library (as a trainee and as an Admin) must find no Training Library file for any of them: each
// party's full name (both ways round), "Dana Whitfield" and "Whitfield" (Keystone's adjuster on his file), the
// parties' dates of birth, phones and e-mail, the plates, VINs, licences, policy, claim and report numbers, and
// the date of loss. The values are in fixtures/john-doe-file.json (copied from the CM course). check-data.mjs
// checks every one of them in the data itself, with the addresses and every adjuster's and attorney's name
// (a search for those words, any order, anywhere on a file, also meets unrelated files: "47 Fenwick St" finds
// an adjuster named Fenwick, so the data check is the one that decides them).
// The only files let through are the ones check-data.mjs lists as PENDING (generated from another course, so
// renamed only with the owner's say): MC-77, the Med Sum & Demand course's client Dana Whitfield, and MC-65, whose
// insured is a Marcus Bell. "Marcus Bell", "Birch Ave" and the DOL unpadded ("2/6/2026") are searched too: the search
// used to match the middle of a word, words in different fields and dates on their digits (case-search.js).
// Usage: node .github/scripts/conflict-check-clear.cjs   (from the repository root; needs playwright)
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = process.cwd();
const J = JSON.parse(fs.readFileSync(path.join(ROOT, '.github/scripts/fixtures/john-doe-file.json'), 'utf8'));
const PENDING = { 'Dana Whitfield': ['MC-77'], 'Whitfield Dana': ['MC-77'], 'Whitfield': ['MC-77'], 'Marcus Bell': ['MC-65'] };
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };
const server = http.createServer((req, res) => {
    let f = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname)); if (f.endsWith('/')) f += 'index.html';
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); res.end(fs.readFileSync(f));
});

// what a trainee types in the Conflict Check
const QUERIES = [
    ...J.people.parties.concat('Dana Whitfield').flatMap(n => { const w = n.split(' '); return [n, `${w.slice(1).join(' ')} ${w[0]}`]; }),
    'Whitfield',
    ...J.dobs, ...J.phones, ...J.emails, ...J.plates, ...J.vins, ...J.licences, ...J.policies, ...J.claims, ...J.reports,
    J.crash.dol, `${J.crash.dol} ${J.crash.streets[0]}`,
    // the search matches words from their start, in one field, and dates as dates: "Marcus Bell" (Harbor Point's adjuster
    // on John's file) found MC-09 by "Bella Cucina" and its attorney Marcus Reyes, "Birch Ave" found "Birchwood" and
    // "gave", and "2/6/2026" (the DOL unpadded) found 04/26/2026 by its digits run together. Only MC-65's insured, a
    // Marcus Bell (PENDING in check-data.mjs), is let through.
    'Marcus Bell', ...J.crash.streets, J.crash.dol.replace(/(^|\/)0/g, '$1')
];

(async () => {
    await new Promise(r => server.listen(0, r));
    const base = `http://localhost:${server.address().port}/`;
    const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
    const failures = []; const fail = (m) => failures.push(m);
    async function open(session) {
        const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
        page.on('pageerror', e => fail(`${session.userType}: page error: ${e.message}`));
        page.on('dialog', d => d.accept());
        await page.route('**/api/**', route => {
            const u = new URL(route.request().url());
            const j = (o) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(o) });
            if (u.pathname === '/api/state') return j({ paused: false, locked: false, announcement: null, alert: { active: false }, ping: null });
            if (u.pathname === '/api/case-repository') return j({ success: true, cases: [] });
            return j({ success: true });
        });
        await page.addInitScript(s => sessionStorage.setItem('LSH_SESSION_V1', JSON.stringify(s)), session);
        await page.goto(base + '?program=cm', { waitUntil: 'load' });
        await page.waitForTimeout(1200);
        return page;
    }
    // the files the case header's search bar lists for a query, as Training Library ids
    const searchBar = (page, q) => page.evaluate(async (q) => {
        const input = document.getElementById('cl-bar-input');
        if (!input) return null;
        input.focus(); input.value = q; input.dispatchEvent(new Event('input', { bubbles: true }));
        await new Promise(r => setTimeout(r, 30));
        const byNumber = Object.fromEntries((window.MOCK_CASES || []).map(c => [c.caseNumber, c.id]));
        return [...document.querySelectorAll('#cl-bar-results .clb-row')].map(r => {
            const tag = r.querySelector('.cl-tag'), t = tag ? tag.textContent.trim() : '';
            const m = t.match(/MC-\d+/);
            return m ? m[0] : (byNumber[t] || `? ${r.querySelector('.nm') ? r.querySelector('.nm').textContent.trim() : t}`);
        });
    }, q);

    for (const session of [{ username: 'ci', fullName: 'CI Trainee', batchId: 'B1', userType: 'Trainee' }, { username: 'trainer', fullName: 'CI Trainer', batchId: 'B1', userType: 'Admin' }]) {
        const page = await open(session);
        if (!(await page.evaluate(() => (window.MOCK_CASES || []).length))) { fail(`${session.userType}: the Training Library did not load`); await page.close(); continue; }
        // the bar works at all: a Training Library client is found by name
        const probe = await searchBar(page, 'Darius Thackeray');
        if (!probe) { fail(`${session.userType}: no search bar (#cl-bar-input) in the case header`); await page.close(); continue; }
        if (!probe.includes('MC-53')) fail(`${session.userType}: a search for "Darius Thackeray" should find MC-53 (the search itself is broken): ${JSON.stringify(probe)}`);
        for (const q of QUERIES) {
            const hits = await searchBar(page, q), allowed = PENDING[q] || [];
            const wrong = hits.filter(id => !allowed.includes(id));
            if (wrong.length) fail(`${session.userType}: the Conflict Check search "${q}" finds ${wrong.join(', ')}; it should come back clear (John Doe v. Robert Smith)`);
        }
        // the Case Library's own search (🔍 Open Case Library) answers the same
        const lib = await page.evaluate(async (qs) => {
            if (typeof openCaseLibrary !== 'function') return null;
            openCaseLibrary('search'); const out = {};
            for (const q of qs) { clSearch(q); await new Promise(r => setTimeout(r, 10)); out[q] = document.querySelectorAll('#cl-body .cl-row').length; }
            closeCaseLibrary(); return out;
        }, QUERIES.filter(q => !PENDING[q]));
        if (lib) for (const [q, n] of Object.entries(lib)) if (n) fail(`${session.userType}: the Case Library search "${q}" lists ${n} file(s); it should come back clear`);
        await page.close();
    }

    await browser.close(); server.close();
    console.log(`Searched CaseWorX for ${QUERIES.length} of John Doe's identifiers, as a trainee and as an Admin.`);
    if (failures.length) { console.log(`\n${failures.length} failure(s):`); failures.forEach((f, i) => console.log(`${i + 1}. ${f}`)); process.exit(1); }
    console.log('John Doe\'s Conflict Check comes back clear.');
})().catch(e => { console.error(e); process.exit(1); });
