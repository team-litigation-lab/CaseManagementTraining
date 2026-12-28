// Training Library documents (library-docs.js), in a browser with /api answered by the test.
//
// Checks:
//   - every Doc Hub row of every Training Library file, in the file as it is and in each program's start state
//     (`start.cs`: the Closing Specialist's file, not settled yet), renders a document: one or more pages, each
//     marked "Training document: fictional";
//   - the key figures of the row's summary are in the document itself (not only in the Doc Hub line over it):
//     every amount, every date (MM/DD/YYYY), every claim, report or file number;
//   - a bill's lines total its balance (charges less payments and credits), and that balance is the one the summary
//     shows; a provider ledger's and a cost ledger's lines add up to their totals; a lien letter carries the lien's
//     file number, the client's name, DOB and DOL; the open file's retainer shows both tiers; a retainer is for the injury
//     claims, or on a property-damage-only file (MC-53) for the vehicle, with no injury wording;
//   - a row with itemized `lines` (mock-cases.js): its lines (less its `payments`) total the summary's balance or lien
//     amount, and the document, in the file as it is and in every start state, shows every line;
//   - every billing error the trainer key plants is on its document, unmarked (PLANTED below): the duplicate line twice,
//     the visits dated before the accident, the sibling's visit with his name and DOB, the third graft, the no-show,
//     the new injury's visits, the unrelated items on a lien itemization; and the total less those lines is the
//     corrected figure the key gives;
//   - in the case: a library file's Doc Hub rows have 👁 View document (an Admin's file, a Closing Specialist
//     trainee's view of the file not settled yet, and a saved case that is work on a library file); it opens the
//     document in a window that fits 1366×768, Print prints it alone, ✕ and Escape close it; the button is never
//     saved with the case and opening a document isn't a change to the case; a row with an uploaded file keeps
//     the file (no button), and a row that isn't a library summary gets none;
//   - no page errors.
// Screenshots (MC-66: the UM settlement release, a bill, the retainer, a CS lien letter; MC-65's Trinity bill) go to $LIBRARY_DOCS_SHOTS
// (default: a temporary folder).
// Usage: node .github/scripts/library-docs.cjs   (from the repository root; needs `npm i playwright`)
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path'); const os = require('os');
const ROOT = process.cwd();
const SHOTS = process.env.LIBRARY_DOCS_SHOTS || fs.mkdtempSync(path.join(os.tmpdir(), 'library-docs-'));
fs.mkdirSync(SHOTS, { recursive: true });
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg' };
const server = http.createServer((req, res) => {
    let f = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname)); if (f.endsWith('/')) f += 'index.html';
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); res.end(fs.readFileSync(f));
});
const failures = []; const fail = (m) => failures.push(m);

async function page(browser, base, session, viewport) {
    const pg = await browser.newPage({ viewport: viewport || { width: 1366, height: 768 } });
    pg.on('pageerror', e => fail(`page error (${session.username}): ${e.message}`));
    pg.on('dialog', d => d.accept());
    if (process.env.TAILWIND_JS) await pg.route('https://cdn.tailwindcss.com/**', r => r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(process.env.TAILWIND_JS) }));
    await pg.route('**/api/**', async route => {
        const u = new URL(route.request().url());
        const j = (o) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(o) });
        if (u.pathname === '/api/state') return j({ paused: false, locked: false, announcement: { text: 'CI' }, alert: { active: false }, ping: null });
        if (u.pathname === '/api/case-repository' && !u.searchParams.get('library')) return j({ success: true, cases: [] });
        return j({ success: true });
    });
    await pg.addInitScript((s) => sessionStorage.setItem('LSH_SESSION_V1', JSON.stringify(s)), session);
    await pg.goto(base, { waitUntil: 'load' });
    await pg.waitForFunction(() => window.lshLibraryDocs && window.openMockCase && document.getElementById('doc-body'), null, { timeout: 15000 });
    await pg.waitForTimeout(500);
    return pg;
}
// The Doc Hub rows on screen: does each have the button?
const rowsOnScreen = (pg) => pg.evaluate(() => Array.from(document.querySelectorAll('#doc-body > tr')).map(tr => ({
    text: (tr.querySelector('td:nth-child(2) [contenteditable]') || {}).innerText || '', button: !!tr.querySelector('.ldoc-view'),
    shown: !!(tr.querySelector('.ldoc-view') && tr.querySelector('.ldoc-view').getBoundingClientRect().width > 0) })));
async function openRow(pg, re) {
    const i = await pg.evaluate((src) => Array.from(document.querySelectorAll('#doc-body > tr')).findIndex(tr => new RegExp(src).test(tr.textContent)), re.source);
    if (i < 0) { fail(`no Doc Hub row matches ${re}`); return false; }
    await pg.evaluate(() => showTab('docs'));
    await pg.locator('#doc-body > tr').nth(i).locator('.ldoc-view').click();
    await pg.waitForSelector('#ldoc-modal .ld-paper', { timeout: 3000 }).catch(() => fail(`👁 View document didn't open the document for ${re}`));
    return true;
}
// The billing errors the trainer keys plant (mock-cases.js `key`), each on its document: `pick` finds the erroneous
// lines among the rendered lines ({ date, code, desc, amt } in cents), `count` is how many it must find, `err` the
// amount the key calls wrong (cents) and `corrected` the figure once those lines come off. `inKey`: figures the key states.
const before = (a, b) => { const k = (d) => d.slice(6, 10) + d.slice(0, 2) + d.slice(3, 5); return k(a) < k(b); };
const PLANTED = [
    { id: 'MC-65', doc: /^Trinity Orthopedic Associates: itemized/, what: 'the 02/16/2026 post-op visit billed twice',
        pick: (r) => r.date === '02/16/2026' && r.code === '99213', count: 2, same: true, codeCount: ['99213', 5], err: 25000, corrected: 135000, inKey: ['$1,350.00', '02/16/2026', 'five 99213'] },
    { id: 'MC-66', doc: /^Cedar Valley Chiropractic: itemized/, what: 'six visits 01/06/2026 – 02/10/2026, before the 02/20/2026 accident',
        pick: (r, c) => before(r.date, c.dateOfLoss), count: 6, dates: ['01/06/2026', '02/10/2026'], err: 72000, corrected: 540000, inKey: ['$720.00', '$5,400.00', '01/06/2026 – 02/10/2026'] },
    { id: 'MC-69', doc: /^NeuroCare Brain Injury Clinic: itemized/, what: 'the 07/13/2026 follow-up billed twice',
        pick: (r) => r.date === '07/13/2026' && r.code === '99214', count: 2, same: true, codeCount: ['99214', 7], err: 22500, corrected: 520000, inKey: ['$5,200.00', '07/13/2026', 'seven 99214'] },
    { id: 'MC-70', doc: /^Motion Sports Physical Therapy: itemized/, what: 'a 05/22/2026 no-show billed',
        pick: (r) => r.date === '05/22/2026' && /no-show/i.test(r.desc), count: 1, err: 19000, corrected: 336000, inKey: ['$190.00', '$3,360.00', '05/22/2026'] },
    { id: 'MC-72', doc: /^Reconstructive Plastic Surgery of Houston: itemized/, what: 'a third skin graft on 05/09/2026',
        pick: (r) => r.date === '05/09/2026' && r.code === '15100', count: 1, codeCount: ['15100', 3], err: 680000, corrected: 1504000, inKey: ['$15,040.00', '$21,840.00', '05/09/2026'] },
    { id: 'MC-73', doc: /^Orlando Children's Hospital: itemized/, what: "her brother Lucas's ER visit (another DOB) on Mia's account",
        pick: (r, c) => /Lucas Ortiz/.test(r.desc) && /DOB \d{2}\/\d{2}\/\d{4}/.test(r.desc) && !r.desc.includes(c.client.dob), count: 1, err: 95000, corrected: 0, inKey: ['$950.00', 'Lucas', '$0.00'] },
    { id: 'MC-74', doc: /^Midtown Physical Therapy: itemized/, what: 'three visits for a 08/30/2026 ankle sprain, a new injury after the accident',
        pick: (r) => /ankle/i.test(r.desc) && before('08/30/2026', r.date) && /08\/30\/2026/.test(r.desc), count: 3, err: 48000, corrected: 155000, inKey: ['$480.00', '08/30/2026'] },
    { id: 'MC-68', doc: /^Medicare — Benefits Coordination & Recovery Center: lien letter/, what: 'a cardiology visit for atrial fibrillation on the conditional payments',
        pick: (r) => /cardiology/i.test(r.desc) && /atrial fibrillation/i.test(r.desc), count: 1, err: 64000, corrected: 2134000, inKey: ['$640.00', '$21,340.00'] },
    { id: 'MC-71', doc: /^Meridian Choice Health: lien letter/, what: 'endocrinology and diabetes supplies on the itemization',
        pick: (r) => /endocrinology/i.test(r.desc) && /diabetes/i.test(r.desc), count: 1, err: 86500, corrected: 159000, inKey: ['$865.00', '$1,590.00'] }
];
const modalText = (pg) => pg.evaluate(() => { const m = document.querySelector('#ldoc-modal .ldm-scroll'); return m ? m.innerText.replace(/\s+/g, ' ') : ''; });

(async () => {
    await new Promise(r => server.listen(0, r));
    const base = `http://localhost:${server.address().port}/`;
    const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
    const admin = await page(browser, base, { username: 'trainer-ci', fullName: 'Ci Trainer', batchId: 'B300926', userType: 'Admin' });

    // 1. every row of every file and start state renders a document with its figures
    const all = await admin.evaluate(() => {
        const cents = (s) => Math.round(parseFloat(String(s).replace(/,/g, '')) * 100);
        const MONEY = /\$\s?(\d{1,3}(?:,\d{3})*(?:\.\d{2})?|\d+(?:\.\d{2})?)(?!\d)/g;
        const out = { rows: 0, files: 0, states: 0, bills: 0, problems: [] };
        const box = document.createElement('div'); box.style.cssText = 'position:absolute;left:-99999px;width:900px'; document.body.appendChild(box);
        MOCK_CASES.forEach(c => {
            out.files++;
            const states = [['as it is', c]].concat(Object.entries(c.start || {}).map(([p, st]) => [`start.${p}`, Object.assign({}, c, st, { client: Object.assign({}, c.client, st.client || {}) })]));
            const baseRate = ((c.docs || []).map(d => /attorney fee (\d+⅓?%)/.exec(d.summary)).find(Boolean) || [])[1];
            states.forEach(([state, cc]) => {
                out.states++;
                (cc.docs || []).forEach(d => {
                    out.rows++;
                    const where = `${c.id} (${state}) ${d.cat}: "${d.summary.slice(0, 70)}…"`;
                    let doc;
                    try { doc = lshLibraryDocs.build(cc, d.cat, d.summary, { baseRate }); } catch (e) { out.problems.push(`${where}: ${e.message}`); return; }
                    box.innerHTML = doc.html;
                    const papers = box.querySelectorAll('.ld-paper');
                    const text = box.innerText.replace(/\s+/g, ' ');
                    if (!papers.length || text.length < 200) { out.problems.push(`${where}: no document`); return; }
                    papers.forEach(pp => { if (!/Training document: fictional/i.test(pp.innerText)) out.problems.push(`${where}: a page isn't marked as a training document`); });
                    if (/\bundefined\b|\bNaN\b|\[object/.test(text)) out.problems.push(`${where}: undefined/NaN in the document`);
                    const amounts = new Set(Array.from(text.matchAll(MONEY)).map(m => cents(m[1])));
                    const miss = [];
                    Array.from(d.summary.matchAll(MONEY)).forEach(m => { if (!amounts.has(cents(m[1]))) miss.push('$' + m[1]); });
                    Array.from(d.summary.matchAll(/\b\d{2}\/\d{2}\/\d{4}\b/g)).forEach(m => { if (!text.includes(m[0])) miss.push(m[0]); });
                    Array.from(d.summary.matchAll(/\b(?=[A-Z0-9-]*\d)[A-Z0-9]+(?:-[A-Z0-9]+)+\b/g)).forEach(m => { if (!text.includes(m[0])) miss.push(m[0]); });
                    if (miss.length) out.problems.push(`${where}: missing ${miss.join(', ')}`);
                    // a bill's lines total its balance, and the balance is the summary's
                    box.querySelectorAll('table.ld-bill').forEach(t => {
                        out.bills++;
                        const chg = [...t.querySelectorAll('[data-ld-charge]')].reduce((a, r) => a + +r.dataset.ldCharge, 0);
                        const cr = [...t.querySelectorAll('[data-ld-credit]')].reduce((a, r) => a + +r.dataset.ldCredit, 0);
                        const bal = +t.dataset.ldBalance, said = /Balance shown: \$\s?([\d,.]+)/.exec(d.summary);
                        if (chg - cr !== bal) out.problems.push(`${where}: the bill's lines (${chg} − ${cr}) don't total its balance ${bal}`);
                        if (said && cents(said[1]) !== bal) out.problems.push(`${where}: the bill's balance ${bal} isn't the summary's ${said[1]}`);
                        if ([...t.querySelectorAll('[data-ld-credit]')].some(r => +r.dataset.ldCredit < 0)) out.problems.push(`${where}: a negative credit on the bill`);
                    });
                    box.querySelectorAll('table.ld-ledger, table.ld-costs').forEach(t => {
                        const sum = [...t.querySelectorAll('[data-ld-line]')].reduce((a, r) => a + +r.dataset.ldLine, 0);
                        if (sum !== +t.dataset.ldTotal) out.problems.push(`${where}: the ledger's lines (${sum}) don't add up to its total ${t.dataset.ldTotal}`);
                    });
                    if (/: lien letter|: payoff letter/.test(d.summary)) {
                        const ent = d.summary.split(':')[0], l = (cc.liens || []).find(x => x.entity === ent);
                        if (!l) out.problems.push(`${where}: no lien on the file for ${ent}`);
                        else for (const want of [l.file, cc.client.name, cc.client.dob, cc.dateOfLoss]) if (want && !text.includes(want)) out.problems.push(`${where}: the letter lacks ${want}`);
                    }
                    if (/one tier before suit and a higher tier/.test(d.summary) && !(/33⅓%/.test(text) && /40%/.test(text))) out.problems.push(`${where}: the open file's retainer doesn't show both tiers`);
                    // the retainer's claim follows the file: a property-damage-only file (MC-53: a parked, unoccupied car) is not an injury claim
                    if (/Contingency Fee Agreement/i.test(text)) {
                        const pdOnly = /^\s*no injury/i.test((cc.injury || {}).primary || '');
                        if (pdOnly && (/Injuries from|claims for personal injury|medical records and bills/i.test(text) || !/Property damage to the Client's vehicle/.test(text))) out.problems.push(`${where}: a property-damage-only file's retainer speaks of injuries`);
                        if (!pdOnly && !/claims for personal injury/.test(text)) out.problems.push(`${where}: an injury file's retainer doesn't say it is for the personal injury claims`);
                    }
                });
            });
        });
        box.remove();
        return out;
    });
    all.problems.forEach(fail);
    if (all.files < 38 || all.rows < 318 || all.bills < 50) fail(`too few rows checked: ${JSON.stringify({ files: all.files, rows: all.rows, bills: all.bills })}`);

    // 1b. itemized rows: their lines total the summary's figure, every state's document shows them, and each planted error is on it
    const spec = PLANTED.map(x => Object.assign({}, x, { doc: x.doc.source, pick: x.pick.toString(), before: before.toString() }));
    const item = await admin.evaluate((spec) => {
        const cents = (s) => Math.round(parseFloat(String(s).replace(/,/g, '')) * 100), d$ = (n) => Math.round(Number(n) * 100);
        const fmt = (c) => '$' + (c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        const out = { itemized: 0, problems: [], found: [] };
        const box = document.createElement('div'); box.style.cssText = 'position:absolute;left:-99999px;width:900px'; document.body.appendChild(box);
        const statesOf = (c) => [['as it is', c]].concat(Object.entries(c.start || {}).map(([p, st]) => [`start.${p}`, Object.assign({}, c, st, { client: Object.assign({}, c.client, st.client || {}) })]));
        // the rendered lines of a row's document, in every state that has the row
        const rendered = (c, row) => statesOf(c).filter(([, cc]) => (cc.docs || []).some(d => d.summary === row.summary)).map(([state, cc]) => {
            const d = cc.docs.find(x => x.summary === row.summary);
            box.innerHTML = lshLibraryDocs.build(cc, d.cat, d.summary, {}).html;
            const lines = [...box.querySelectorAll('tr[data-ld-charge]')].map(tr => { const td = [...tr.cells].map(x => x.innerText.trim()); return { date: td[0], code: td[1], desc: td[2], amt: +tr.dataset.ldCharge }; })
                .concat([...box.querySelectorAll('tr[data-ld-paid]')].map(tr => { const td = [...tr.cells].map(x => x.innerText.trim()); return { date: td[1], code: '', desc: td[0], amt: +tr.dataset.ldPaid }; }));
            const credits = [...box.querySelectorAll('tr[data-ld-credit]')].reduce((a, tr) => a + +tr.dataset.ldCredit, 0);
            const lien = box.querySelector('table.ld-lien[data-ld-total]');
            return { state, cc, lines, credits, text: box.innerText.replace(/\s+/g, ' '), total: lien ? +lien.dataset.ldTotal : null };
        });
        MOCK_CASES.forEach(c => (c.docs || []).filter(d => Array.isArray(d.lines)).forEach(row => {
            out.itemized++;
            const where = `${c.id} ${row.summary.split(':')[0]}`;
            const said = /Balance shown: \$\s?([\d,.]+)/.exec(row.summary) || /: \$\s?([\d,.]+)\.?$/.exec(row.summary);
            const sum = row.lines.reduce((a, l) => a + d$(l.charge != null ? l.charge : l.paid), 0) - (row.payments || []).reduce((a, x) => a + d$(x.amount), 0);
            if (!said || cents(said[1]) !== sum) out.problems.push(`${where}: its lines total ${fmt(sum)}, not the ${said ? '$' + said[1] : '(no figure)'} its summary shows`);
            const docs = rendered(c, row);
            if (docs.length < 1 + Object.values(c.start || {}).filter(st => (st.docs || []).some(d => d.summary === row.summary)).length) out.problems.push(`${where}: not rendered in every state that has the row`);
            docs.forEach(r => {
                if (r.lines.length !== row.lines.length) out.problems.push(`${where} (${r.state}): the document shows ${r.lines.length} of its ${row.lines.length} lines`);
                row.lines.forEach(l => { if (!r.text.includes(l.date) || !r.text.includes(l.desc)) out.problems.push(`${where} (${r.state}): the line "${l.date} ${l.desc}" isn't on the document`); });
                if (r.total != null && r.lines.reduce((a, x) => a + x.amt, 0) !== r.total) out.problems.push(`${where} (${r.state}): the itemization doesn't add up to the letter's ${fmt(r.total)}`);
            });
        }));
        const before = eval('(' + spec[0].before + ')');
        spec.forEach(x => {
            const c = MOCK_CASES.find(k => k.id === x.id), pick = eval('(' + x.pick + ')');
            const row = c && (c.docs || []).find(d => new RegExp(x.doc).test(d.summary));
            if (!row || !Array.isArray(row.lines)) { out.problems.push(`${x.id}: the document with ${x.what} has no itemized lines`); return; }
            const key = (c.key || []).join(' ');
            x.inKey.forEach(k => { if (!key.includes(k)) out.problems.push(`${x.id}: the trainer key no longer says "${k}" (${x.what}): check PLANTED against the key`); });
            rendered(c, row).forEach(r => {
                const where = `${x.id} (${r.state}) ${row.summary.split(':')[0]}`;
                const bad = r.lines.filter(l => pick(l, r.cc));
                if (bad.length !== x.count) out.problems.push(`${where}: ${x.what}: ${bad.length} such lines on the document, not ${x.count}`);
                if (x.same && bad.length && bad.some(l => l.desc !== bad[0].desc || l.amt !== bad[0].amt || l.code !== bad[0].code)) out.problems.push(`${where}: the duplicate lines aren't identical`);
                if (x.codeCount && r.lines.filter(l => l.code === x.codeCount[0]).length !== x.codeCount[1]) out.problems.push(`${where}: not ${x.codeCount[1]} ${x.codeCount[0]} lines`);
                if (x.dates && (!bad.some(l => l.date === x.dates[0]) || !bad.some(l => l.date === x.dates[1]))) out.problems.push(`${where}: the visits don't run ${x.dates.join(' – ')}`);
                bad.forEach(l => { if (!r.text.includes(l.date) || !r.text.includes(l.desc)) out.problems.push(`${where}: the line "${l.date} ${l.desc}" isn't visible`); });
                const err = x.same ? bad.slice(1).reduce((a, l) => a + l.amt, 0) : bad.reduce((a, l) => a + l.amt, 0);
                const total = r.lines.reduce((a, l) => a + l.amt, 0) - r.credits;
                if (err !== x.err) out.problems.push(`${where}: the erroneous lines come to ${fmt(err)}, not the key's ${fmt(x.err)}`);
                if (total - err !== x.corrected) out.problems.push(`${where}: the total ${fmt(total)} less ${fmt(err)} is ${fmt(total - err)}, not the corrected ${fmt(x.corrected)}`);
                if (/duplicate|billed twice|in error|unrelated|not related|pre-accident|before the accident|wrong patient/i.test(r.text)) out.problems.push(`${where}: the document points out the error ("${(/duplicate|billed twice|in error|unrelated|not related|pre-accident|before the accident|wrong patient/i.exec(r.text) || [])[0]}"): the trainee must find it`);
                if (!/Training document: fictional/i.test(r.text)) out.problems.push(`${where}: not marked as a training document`);
                if (r.state === 'as it is') out.found.push(`${x.id}: ${x.what}`);
            });
        });
        box.remove();
        return out;
    }, spec);
    item.problems.forEach(fail);
    if (item.found.length !== PLANTED.length || item.itemized < PLANTED.length) fail(`planted errors found on ${item.found.length} of ${PLANTED.length} documents (${item.itemized} itemized rows)`);

    // 2. in the case, as an Admin (the library file itself): MC-66, settled
    await admin.evaluate(() => openMockCase('MC-66', { silent: true })); await admin.waitForTimeout(900);
    await admin.evaluate(() => showTab('docs')); await admin.waitForTimeout(200);
    let rows = await rowsOnScreen(admin);
    if (rows.length < 8 || rows.some(r => !r.button || !r.shown)) fail(`MC-66's Doc Hub rows don't all have 👁 View document: ${JSON.stringify(rows.map(r => [r.text.slice(0, 30), r.button, r.shown]))}`);
    // (other scripts leave an empty style="" on fields as the page settles: not a change to the case, and not ours)
    const sigOf = (pg) => pg.evaluate(() => JSON.stringify(buildCaseContentPayload()).replace(/ style=\\"\\"/g, ''));
    const sigBefore = await sigOf(admin);
    if (/ldoc-view|View document/.test(sigBefore)) fail('the 👁 View document button is saved with the case');
    await openRow(admin, /Settlement release \(UM\)/);
    let t = await modalText(admin);
    for (const want of ['Elena Rodriguez', 'Allied Heartland Insurance', 'AHI-UIM-26-7715', '$ 45,000.00', '09/30/2026', '02/20/2026', 'Forty-Five Thousand', 'Training document: fictional', 'Atty. Marcus Reyes'])
        if (!t.includes(want)) fail(`MC-66's UM release lacks "${want}"`);
    const fit = await admin.evaluate(() => { const b = document.querySelector('#ldoc-modal .ldm-box').getBoundingClientRect(); const fs = getComputedStyle(document.querySelector('#ldoc-modal .ld-paper p')).fontSize;
        return { top: b.top, left: b.left, bottom: b.bottom, right: b.right, w: innerWidth, h: innerHeight, font: parseFloat(fs), print: !!document.querySelector('#ldoc-modal [data-ldm="print"]'), x: !!document.querySelector('#ldoc-modal [data-ldm="close"]') }; });
    if (fit.top < 0 || fit.left < 0 || fit.bottom > fit.h || fit.right > fit.w) fail(`the document window doesn't fit ${fit.w}×${fit.h}: ${JSON.stringify(fit)}`);
    if (fit.font < 14 || !fit.print || !fit.x) fail(`the document window: type under 14px, or no Print or ✕: ${JSON.stringify(fit)}`);
    await admin.screenshot({ path: path.join(SHOTS, 'mc66-settlement-release-um.png') });
    await admin.click('#ldoc-modal [data-ldm="print"]'); await admin.waitForTimeout(300);
    const printed = await admin.evaluate(() => { const f = document.getElementById('ldoc-print'); const d = f && f.contentDocument; return d ? { papers: d.querySelectorAll('.ld-paper').length, text: d.body.innerText.slice(0, 2000) } : null; });
    if (!printed || printed.papers < 1 || !/AHI-UIM-26-7715/.test(printed.text)) fail(`Print didn't print the document alone: ${JSON.stringify(printed && { papers: printed.papers })}`);
    await admin.keyboard.press('Escape'); await admin.waitForTimeout(100);
    if (await admin.$('#ldoc-modal')) fail('Escape did not close the document');

    await openRow(admin, /Cedar Valley Chiropractic: itemized statement/);
    t = await modalText(admin);
    for (const want of ['Cedar Valley Chiropractic', 'ITEMIZED STATEMENT', '07/30/2026', '02/23/2026 – 07/17/2026', '$ 6,120.00', 'Elena Rodriguez', '11/19/1984'])
        if (!t.includes(want)) fail(`MC-66's Cedar Valley bill lacks "${want}"`);
    if ((t.match(/\b98940\b/g) || []).length !== 6 || !t.includes('01/06/2026') || !t.includes('02/10/2026')) fail(`MC-66's Cedar Valley bill doesn't show the six 01/06/2026 – 02/10/2026 visits: ${t.slice(0, 600)}`);
    await admin.screenshot({ path: path.join(SHOTS, 'mc66-bill-cedar-valley.png') });
    await admin.evaluate(() => { const sc = document.querySelector('#ldoc-modal .ldm-scroll'), tb = sc.querySelector('table.ld-bill'); sc.scrollTop = tb.offsetTop - 12; });
    await admin.screenshot({ path: path.join(SHOTS, 'mc66-bill-cedar-valley-lines.png') });
    await admin.click('#ldoc-modal [data-ldm="close"]'); await admin.waitForTimeout(100);
    if (await admin.$('#ldoc-modal')) fail('✕ did not close the document');
    await openRow(admin, /Metro Imaging Partners: itemized statement/);
    t = await modalText(admin);
    if (!/Allcare Health Plans/.test(t) || !t.includes('$ 1,100.00') || !t.includes('$ 2,900.00')) fail(`MC-66's Metro Imaging bill doesn't show who paid (Allcare $ 1,100.00 of $ 2,900.00): ${t.slice(0, 400)}`);
    await admin.keyboard.press('Escape');
    await openRow(admin, /Retainer agreement/);
    t = await modalText(admin);
    if (!/33⅓%/.test(t) || !/Contingency Fee Agreement/i.test(t)) fail(`MC-66's retainer lacks the fee: ${t.slice(0, 300)}`);
    await admin.screenshot({ path: path.join(SHOTS, 'mc66-retainer.png') });
    await admin.keyboard.press('Escape');
    const sigAfter = await sigOf(admin);
    if (sigAfter !== sigBefore) {
        const at = [...sigBefore].findIndex((ch, i) => ch !== sigAfter[i]);
        fail(`opening documents changed the case: …${sigBefore.slice(Math.max(0, at - 80), at + 80)}… → …${sigAfter.slice(Math.max(0, at - 80), at + 80)}…`);
    }

    // a row with an uploaded file keeps it (no button); a row that isn't a library summary gets none
    await admin.evaluate(() => {
        const tr = document.querySelectorAll('#doc-body > tr')[0];
        tr.querySelector('.doc-attachment').innerHTML = '<a href="/api/file?key=documents/x.pdf" download="x.pdf" data-r2-key="documents/x.pdf">x.pdf</a>';
        addDocument('Bills'); const last = document.getElementById('doc-body').lastElementChild;
        last.querySelector('[contenteditable]').innerText = 'A bill the trainee typed in themselves.';
    });
    await admin.waitForTimeout(300);
    rows = await rowsOnScreen(admin);
    if (rows[0].button) fail('a row with an uploaded file still has 👁 View document');
    if (rows[rows.length - 1].button) fail('a row that is not a library document has 👁 View document');

    // 3. a Closing Specialist trainee: the file not settled yet (start.cs), view only for their own work's areas
    const cs = await page(browser, base, { username: 'cara', fullName: 'Cara Sol', batchId: 'B1', userType: 'Trainee' });
    await cs.evaluate(() => mockChooseProgram('cs')); await cs.waitForTimeout(400);
    await cs.evaluate(() => openMockCase('MC-66', { silent: true })); await cs.waitForTimeout(1200);
    await cs.evaluate(() => showTab('docs')); await cs.waitForTimeout(200);
    rows = await rowsOnScreen(cs);
    if (rows.some(r => /Settlement release/.test(r.text)) || !rows.some(r => /Medical provider ledger/.test(r.text))) fail(`the CS trainee's MC-66 isn't the open file: ${JSON.stringify(rows.map(r => r.text.slice(0, 40)))}`);
    if (rows.length < 8 || rows.some(r => !r.button || !r.shown)) fail(`the CS trainee's Doc Hub rows don't all have 👁 View document: ${JSON.stringify(rows.map(r => [r.text.slice(0, 30), r.button, r.shown]))}`);
    await openRow(cs, /Allcare Health Plans — Recovery Unit: lien letter/);
    t = await modalText(cs);
    for (const want of ['Allcare Health Plans', 'ALLCARE-902716', 'Elena Rodriguez', '11/19/1984', '02/20/2026', '$ 1,100.00', '03/19/2026', 'Metro Imaging Partners', 'reimbursement', 'MBR-26902716'])
        if (!t.includes(want)) fail(`the CS lien letter (Allcare) lacks "${want}"`);
    await cs.screenshot({ path: path.join(SHOTS, 'mc66-cs-lien-letter-allcare.png') });
    await cs.keyboard.press('Escape');
    await openRow(cs, /OAG Child Support/);
    t = await modalText(cs);
    if (!t.includes('OAG-902716') || !t.includes('DF-19-04482') || !t.includes('$ 3,850.00')) fail(`the OAG child support lien letter lacks its file, cause number or amount: ${t.slice(0, 300)}`);
    await cs.keyboard.press('Escape');
    await openRow(cs, /Pinnacle Plaintiff Funding: payoff letter/);
    t = await modalText(cs);
    if (!t.includes('PINNACLE-902716') || !t.includes('08/15/2026') || !t.includes('$ 3,310.00') || !t.includes('$ 2,500.00') || !t.includes('04/20/2026')) fail(`the Pinnacle payoff letter lacks its file, good-through date, payoff or advance: ${t.slice(0, 300)}`);
    await cs.keyboard.press('Escape');
    await openRow(cs, /Retainer \(contingency fee agreement\)/);
    t = await modalText(cs);
    if (!/33⅓%/.test(t) || !/40%/.test(t)) fail(`the open file's retainer doesn't show the pre-suit and suit tiers: ${t.slice(0, 400)}`);
    await cs.keyboard.press('Escape');
    if (await cs.evaluate(() => window.mockEditDirty && window.mockEditDirty())) fail('opening documents marked the trainee\'s work on the file as changed');

    // 4. a saved case that is work on a library file (content.trainingLibraryId) has the button too
    const saved = await cs.evaluate(() => { const p = buildCaseContentPayload(); p.trainingLibraryId = 'MC-66'; return p; });
    await admin.evaluate((p) => { closeMockCase && closeMockCase(); blankCaseEditorContent(); applyCaseContentToDOM(p); showTab('docs'); }, saved);
    await admin.waitForTimeout(400);
    rows = await rowsOnScreen(admin);
    if (!rows.length || rows.some(r => r.text.trim() && !r.button)) fail(`a saved case on a library file has rows without 👁 View document: ${JSON.stringify(rows.map(r => [r.text.slice(0, 30), r.button]))}`);
    await openRow(admin, /Lone Star Spine Institute: itemized/);
    t = await modalText(admin);
    if (!t.includes('$ 6,500.00') || !t.includes('04/08/2026 – 08/03/2026')) fail(`the saved case's Lone Star bill: ${t.slice(0, 300)}`);
    await admin.keyboard.press('Escape');

    // 5. MC-65's Trinity bill in the case: the 02/16/2026 post-op visit on two identical lines
    const admin2 = await page(browser, base, { username: 'trainer-ci2', fullName: 'Ci Trainer', batchId: 'B300926', userType: 'Admin' });
    await admin2.evaluate(() => openMockCase('MC-65', { silent: true })); await admin2.waitForTimeout(900);
    await admin2.evaluate(() => showTab('docs')); await admin2.waitForTimeout(200);
    if (await openRow(admin2, /Trinity Orthopedic Associates: itemized statement/)) {
        const lines = await admin2.evaluate(() => [...document.querySelectorAll('#ldoc-modal tr[data-ld-charge]')].map(tr => [...tr.cells].map(x => x.innerText.trim()).join(' | ').trim()));
        if (lines.filter(x => x === '02/16/2026 | 99213 | Post-op visit | $ 250.00 |').length !== 2 || lines.filter(x => / 99213 /.test(x)).length !== 5) fail(`MC-65's Trinity bill doesn't show the 02/16/2026 99213 visit on two lines (five 99213 lines): ${JSON.stringify(lines)}`);
        t = await modalText(admin2);
        if (!t.includes('$ 1,600.00') || !t.includes('David Chen')) fail(`MC-65's Trinity bill lacks its balance or the patient: ${t.slice(0, 300)}`);
        await admin2.evaluate(() => { const sc = document.querySelector('#ldoc-modal .ldm-scroll'), tb = sc.querySelector('table.ld-bill'); sc.scrollTop = tb.offsetTop - 200; });
        await admin2.screenshot({ path: path.join(SHOTS, 'mc65-bill-trinity.png') });
        await admin2.keyboard.press('Escape');
    }

    await browser.close(); server.close();
    console.log(`Checked ${all.rows} Doc Hub rows (${all.files} files, ${all.states} file states, ${all.bills} itemized bills), ${item.itemized} itemized documents and ${PLANTED.length} planted billing errors:\n  - ${item.found.join('\n  - ')}\nScreenshots: ${SHOTS}`);
    if (failures.length) { console.error(`\n${failures.length} problem(s):\n - ` + failures.slice(0, 80).join('\n - ')); process.exit(1); }
    console.log('Training Library documents test passed (every row renders a document with its figures; bills total their balances; the planted billing errors are on their documents; 👁 View document in the case, Print, ✕ and Escape; nothing saved with the case).');
})().catch(e => { console.error(e); process.exit(1); });
