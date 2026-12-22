// The case the course grades, read without a browser (functions/_case-fields.js, used by /api/course-cases), checked
// against the real case editor in a browser. Most older fields are saved by position, and the rows people add sit
// between them, so a field's position moves with the rows before it: caseFields works the offsets out from the rows'
// saved HTML. This check fills a case the way a trainee would (every field, rows in every list, every dropdown moved
// off its default), saves it with the editor's own buildCaseContentPayload, and compares what caseFields reads back
// with what the page shows, field by field, found on the page by its label (never by position). Then the same for the
// Training Library's multi-party file (MC-53, opened as a trainee from a course: an extra dropdown above the editor) and
// for a case saved before the keyed sections (fixtures/case-before-keyed.json, no html.police in the old sense).
// Usage: node .github/scripts/course-case-fields.cjs   (from the repository root; needs `npm i playwright`)
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path'); const { pathToFileURL } = require('url');
const ROOT = process.cwd();
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };
const server = http.createServer((req, res) => {
    let f = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname)); if (f.endsWith('/')) f += 'index.html';
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); res.end(fs.readFileSync(f));
});
const OLD = JSON.parse(fs.readFileSync(path.join(ROOT, '.github/scripts/fixtures/case-before-keyed.json'), 'utf8')).content;
const failures = []; const fail = (m) => failures.push(m);

// What the page shows, found by labels and rows (the same shape caseFields returns, for the fields compared).
function fromPage() {
    const norm = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    // a field's text with its line breaks (innerText would drop them on a tab that isn't showing)
    const txt = (el) => { const c = el.cloneNode(true); c.querySelectorAll('br').forEach(b => b.replaceWith('\n')); c.querySelectorAll('div, p').forEach(d => d.prepend('\n')); return c.textContent; };
    const val = (el) => (el ? norm(el.tagName === 'SELECT' || el.tagName === 'INPUT' ? el.value : txt(el)) : '');
    const byId = (id) => val(document.getElementById(id));
    const card = (head) => [...document.querySelectorAll('.pdf-card')].find(c => { const h = c.querySelector('.section-head'); return h && norm(h.textContent).toLowerCase() === head.toLowerCase(); });
    const field = (root, label, n = 0) => {
        if (!root) return null;
        const l = [...root.querySelectorAll('label')].filter(x => norm(x.textContent).replace(/\s*\*$/, '').toLowerCase().startsWith(label.toLowerCase()))[n];
        if (!l) return null;
        return [...root.querySelectorAll('[contenteditable="true"], select')].find(x => !x.closest('[data-keyed]') && (l.compareDocumentPosition(x) & Node.DOCUMENT_POSITION_FOLLOWING));
    };
    const at = (head, label, n) => val(field(card(head), label, n));
    // a card row: each field under the label before it; a table row: each cell's fields
    const items = (root) => {
        const out = [];
        const walk = (x) => {
            if (x.nodeType !== 1) return;
            if (x.tagName === 'LABEL') { const t = norm([...x.childNodes].filter(c => c.nodeType === 3 || (c.tagName !== 'INPUT' && c.tagName !== 'SELECT')).map(c => c.textContent).join('')); if (t) out.push({ label: t }); [...x.children].forEach(c => { if (c.tagName === 'SELECT') walk(c); }); return; }
            if (x.getAttribute('contenteditable') === 'true') { out.push({ text: val(x), hidden: x.classList.contains('hidden') }); return; }
            if (x.tagName === 'SELECT') { out.push({ select: x.value }); return; }
            if (x.tagName === 'A' && x.getAttribute('href')) { out.push({ link: true }); return; }
            [...x.children].forEach(walk);
        };
        walk(root);
        return out;
    };
    const labelled = (r) => { const o = {}; let label = ''; items(r).forEach(it => { if (it.label !== undefined) { label = it.label.replace(/\s*\*$/, ''); return; } if (it.link) return; const v = it.text !== undefined ? it.text : it.select; if (it.hidden && !v) return; let k = label || 'Detail', n = 2; while (k in o) k = `${label || 'Detail'} (${n++})`; o[k] = v; }); return o; };
    const cols = (r, names) => { const o = {}; [...r.children].forEach((td, i) => { const name = names[i] || `col${i + 1}`; if (name === '-' || name === 'document' || name === 'attachment') return; if (name === 'category') { o[name] = norm(td.textContent); return; } const v = items(td).filter(it => it.text !== undefined || it.select !== undefined).filter(it => !(it.hidden && !it.text)).map(it => it.text !== undefined ? it.text : it.select); o[name] = v.length === 1 ? v[0] : v.length ? v : ''; }); return o; };
    const rowsIn = (id, names) => [...document.getElementById(id).children].map(r => (names ? cols(r, names) : labelled(r)));
    const keyedRows = {}; document.querySelectorAll('[data-keyed="rows"][id]').forEach(el => { keyedRows[el.id] = [...el.children].map(labelled); });
    const keyed = {}; document.querySelectorAll('[data-keyed][id]:not([data-keyed="rows"])').forEach(el => { const f = {}; (el.matches('[contenteditable="true"], select') ? [el] : []).concat([...el.querySelectorAll('[contenteditable="true"], select')]).forEach((x, i) => { f[x.dataset.k || i] = x.tagName === 'SELECT' ? x.value : norm(x.textContent); }); keyed[el.id] = f; });
    const police = labelled(document.getElementById('police-body'));
    return {
        clientName: byId('client-name-field'), phone: byId('client-phone-field'), targetSettlement: val(field(document.getElementById('capture-area'), 'Target Settlement')),
        phase: byId('phase-selector'), caseType: byId('main-case-type'), dateOfLoss: byId('date-of-loss-field'), sol: byId('sol-bar-field'),
        attorney: byId('attorney-field'), caseManager: byId('case-manager-field'),
        profile: { dob: byId('client-dob-field'), ssn: byId('client-ssn-field'), email: byId('client-email-field'), address: byId('client-address-field'),
            emergencyContact: { name: byId('emergency-name-field'), phone: byId('emergency-phone-field'), relationship: at('Emergency Contact', 'Relationship') },
            employer: at('Employment Details', 'Employer Name'), jobTitle: at('Employment Details', 'Job Position'), employmentStatus: at('Employment Details', 'Status'),
            narrative: byId('case-narrative-field') },
        police: { agency: police['Responding Agency'] || '', reportNumber: police['Report Number'] || '', officer: police['Reporting Officer'] || '', narrative: police["Officer's Narrative Summary"] || '' },
        healthInsurance: { carrier: at('Health Insurance', 'Carrier'), memberId: at('Health Insurance', 'Member ID'), groupNumber: at('Health Insurance', 'Group Number') },
        subrogation: { agency: at('Independent Subrogation Card', 'Subro Agency'), lienHolder: at('Independent Subrogation Card', 'Lien Holder'), claimNumber: at('Independent Subrogation Card', 'Claim #'), lienAmount: at('Independent Subrogation Card', 'Lien Amount') },
        otherTreatmentNotes: val(card('Other Treatment Notes') && card('Other Treatment Notes').querySelector('[contenteditable="true"]')),
        clientVehicle: { year: at('Client Vehicle', 'Year'), make: at('Client Vehicle', 'Make'), model: at('Client Vehicle', 'Model'), plate: at('Client Vehicle', 'License Plate'), owner: at('Client Vehicle', 'Registered Owner'), driver: at('Client Vehicle', "Driver's Name") },
        thirdPartyVehicle: { year: at('Third Party Vehicle', 'Year'), make: at('Third Party Vehicle', 'Make'), model: at('Third Party Vehicle', 'Model'), plate: at('Third Party Vehicle', 'License Plate'),
            owner: byId('tp-owner'), driver: byId('tp-driver'), ownerContact: at('Third Party Vehicle', "Vehicle Owner's Contact"), ownerPolicy: at('Third Party Vehicle', "Vehicle Owner's Policy"),
            driverInsured: byId('tp-driver-insured'), carrierPolicy: at('Third Party Vehicle', 'Carrier / Policy'), driverContact: at('Third Party Vehicle', "Driver's Contact"), driverInsurance: at('Third Party Vehicle', "Driver's Insurance") },
        litigation: { sol: byId('sol-litigation-field'), complaintFiled: byId('complaint-filed-field'), discoveryCutoff: byId('discovery-cutoff-field'), trialDate: byId('trial-date-field'),
            tracker: rowsIn('lit-body', ['taskType', 'party', 'dueDate', 'status', 'document', '-']) },
        biClaims: rowsIn('bi-container'), pipUmClaims: rowsIn('pip-um-container'), liens: rowsIn('lien-container'), passengers: rowsIn('passenger-container'),
        chronology: rowsIn('chrono-container', ['datesOfService', 'facility', 'nextAppointment', 'notes', '-']).map(r => Object.assign(r, { datesOfService: [].concat(r.datesOfService || []) })),
        providers: rowsIn('facility-container', ['facility', 'specialty', 'phone', 'email', 'datesOfTreatment', 'status', 'charges', '-']),
        caseCosts: rowsIn('fin-body', ['date', 'assignedTo', 'description', 'amount', '-']),
        documents: rowsIn('doc-body', ['category', 'summary', 'attachment', '-']).map(r => ({ category: r.category, summary: r.summary })),
        notes: rowsIn('note-body', ['date', 'staff', 'text', '-']), tasks: rowsIn('task-body', ['date', 'staff', 'text', '-']),
        keyed, keyedRows
    };
}
// Every field typed into and every dropdown moved, the way a trainee fills a case; rows in every list.
function fillEverything() {
    addPassenger(); addBI(); addBI(); addPIPUM(); addLien(); addChronology(); addChronology();
    const dos = document.querySelector('#chrono-container .chrono-dos-list'); if (dos) addChronoDate(dos.id);
    addFacility(); addFacility(); addRow('lit-body'); addRow('fin-body'); addRow('fin-body'); addDocument('Medical'); addDocument('Police Report');
    addRow('note-body'); addRow('note-body'); addRow('task-body');
    ['addParty', 'addAuthorized', 'addDemand', 'addCounsel', 'addAdr', 'addInsurance'].forEach(f => { try { if (typeof window[f] === 'function') window[f](); } catch (e) { /* not on this page */ } });
    const area = document.getElementById('capture-area');
    let n = 0;
    area.querySelectorAll('[contenteditable="true"]').forEach(el => { if (el.hasAttribute('data-mirror') || el.closest('#kx-intake, #kx-client-id, #kx-pd-photos')) return; n++; el.innerHTML = `V${n} text`; });
    document.getElementById('case-narrative-field').innerHTML = 'A &amp; B &lt;c&gt;<br>line two';
    area.querySelectorAll('select').forEach((s, i) => { if (s.id === 'main-case-type') return; if (s.options.length > 1) s.selectedIndex = 1 + (i % (s.options.length - 1)); });
    document.getElementById('attorney-field').value = 'Atty. Test'; document.getElementById('case-manager-field').value = 'CM Test';
}

const norm = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
function compare(what, got, want, where = '') {
    if (Array.isArray(want)) {
        if (!Array.isArray(got) || got.length !== want.length) { fail(`${what}: ${where} should have ${want.length} rows, has ${Array.isArray(got) ? got.length : JSON.stringify(got)}`); return; }
        want.forEach((w, i) => compare(what, got[i], w, `${where}[${i}]`));
        return;
    }
    if (want && typeof want === 'object') { Object.keys(want).forEach(k => compare(what, got ? got[k] : undefined, want[k], where ? `${where}.${k}` : k)); return; }
    if (norm(got) !== norm(want)) fail(`${what}: ${where} reads "${norm(got)}", the page shows "${norm(want)}"`);
}

(async () => {
    const { caseFields } = await import(pathToFileURL(path.join(ROOT, 'functions/_case-fields.js')).href);
    await new Promise(r => server.listen(0, r));
    const base = `http://localhost:${server.address().port}/`;
    const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
    const open = async (q) => {
        const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
        page.on('pageerror', e => fail(`page error: ${e.message}`));
        page.on('dialog', d => d.accept());
        await page.route('**/api/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(new URL(r.request().url()).pathname === '/api/case-repository' ? { success: true, cases: [] } : { success: true }) }));
        await page.route(/cdn\.tailwindcss\.com/, r => r.fulfill({ contentType: 'text/javascript', body: '' }));
        await page.addInitScript(() => sessionStorage.setItem('LSH_SESSION_V1', JSON.stringify({ username: 'ci', fullName: 'CI Trainee', batchId: 'B1', userType: 'Trainee' })));
        await page.goto(base + q, { waitUntil: 'load' });
        await page.waitForTimeout(2500);
        return page;
    };
    const check = async (what, page, prepare, arg) => {
        const out = await page.evaluate(([prep, fn, a]) => { if (prep) (0, eval)(`(${prep})`)(a); return { content: buildCaseContentPayload(), page: (0, eval)(`(${fn})`)() }; }, [prepare ? prepare.toString() : null, fromPage.toString(), arg]);
        // the payload goes through JSON, as it does to the server and back
        compare(what, caseFields(JSON.parse(JSON.stringify(out.content))), out.page);
        return out;
    };

    // 1. a case filled in everywhere, rows in every list
    let page = await open('');
    const full = await check('a filled case', page, fillEverything);
    const f = caseFields(full.content);
    if (f.biClaims.length !== 2 || f.providers.length !== 2 || !Array.isArray(f.chronology[0].datesOfService) || f.notes.length !== 2) fail(`the rows should all be read: ${JSON.stringify({ bi: f.biClaims.length, providers: f.providers.length, chrono: f.chronology[0], notes: f.notes.length })}`);
    if (f.profile.narrative !== 'A & B <c>\nline two') fail(`a field's markup should come back as text, entities decoded and a line break kept: ${JSON.stringify(f.profile.narrative)}`);
    await page.close();

    // 2. a Training Library file as a course opens it (its own rows, and the program picker above the editor)
    page = await open('?mock=MC-53&program=cm');
    const mc = await check('MC-53 (Thackeray, RPD-26-018842)', page);
    const m = caseFields(mc.content);
    if (m.clientName !== 'Darius Thackeray' || m.dateOfLoss !== '02/06/2026' || m.clientVehicle.plate !== 'PLV-9026' || m.biClaims[0].Carrier !== 'Keystone Mutual Insurance' || m.police.reportNumber !== 'RPD-26-018842') fail(`MC-53 should read as Darius Thackeray's file: ${JSON.stringify({ name: m.clientName, dol: m.dateOfLoss, plate: m.clientVehicle.plate, bi: m.biClaims[0], police: m.police.reportNumber })}`);
    await page.close();

    // 3. a case saved before the keyed sections, opened in the editor
    page = await open('');
    await check('a case saved before the keyed sections', page, (content) => applyCaseContentToDOM(content), OLD);
    await page.close();

    await browser.close(); server.close();
    if (failures.length) { console.error('Course case fields FAILED:\n- ' + failures.slice(0, 60).join('\n- ') + (failures.length > 60 ? `\n… and ${failures.length - 60} more` : '')); process.exit(1); }
    console.log('Course case fields: caseFields reads a filled case, MC-53 and an old case exactly as the editor shows them.');
})().catch(e => { console.error(e); process.exit(1); });
