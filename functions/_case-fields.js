// A saved case's content (the case editor's buildCaseContentPayload in app.js), read back as named fields, without a
// browser — for /api/course-cases, so the course grades "the client's vehicle plate" and not "inputs[45]".
//
// Why it takes work: most of the older fields are saved by POSITION (content.inputs: every contenteditable on the page
// outside [data-keyed], in page order; content.sels: every <select> likewise), and the rows people add (insurance
// cards, liens, providers, notes…) are on the page between them. So a field's index moves with the rows before it:
// the client vehicle's Year is inputs[28] in an empty case and inputs[42] with one BI and one PIP/UM card. The rows
// themselves are saved as their HTML (content.html.*), so counting the fields in each row's HTML gives the offsets.
// The page order is fixed on purpose (.github/scripts/sections.cjs fails if a positional field is added or removed),
// and .github/scripts/course-case-fields.cjs checks this reading against the real editor in a browser.
//
// caseFields(content) → a plain object of strings (text, tags and entities removed) and arrays of row objects; see
// README "What a saved case holds". Nothing here trusts the HTML: it is only ever read as text.

// ---------- a tiny, forgiving HTML reader (no DOM in a Worker) ----------
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };
const decode = (s) => String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (m, e) => {
    if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m; }
    const v = ENT[e.toLowerCase()]; return v === undefined ? m : v;
});
function parseAttrs(s) {
    const out = {};
    const re = /([^\s=\/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
    let m;
    while ((m = re.exec(s || ''))) out[m[1].toLowerCase()] = decode(m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : m[4] !== undefined ? m[4] : '');
    return out;
}
export function parseHtml(html) {
    const root = { tag: '#root', attrs: {}, children: [] }, stack = [root];
    const re = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>|([^<]+)|</g;
    let m;
    const src = String(html || '');
    while ((m = re.exec(src))) {
        const top = stack[stack.length - 1];
        if (m[0].startsWith('<!--')) continue;
        if (m[4] !== undefined || m[0] === '<') { top.children.push(decode(m[4] !== undefined ? m[4] : '<')); continue; }
        const tag = m[2].toLowerCase();
        if (m[1]) {   // a closing tag: close back to its opening (an unmatched one is ignored)
            for (let i = stack.length - 1; i > 0; i--) if (stack[i].tag === tag) { stack.length = i; break; }
            continue;
        }
        const el = { tag, attrs: parseAttrs(m[3]), children: [] };
        top.children.push(el);
        if (!VOID.has(tag) && !/\/\s*$/.test(m[3])) stack.push(el);
    }
    return root;
}
const BLOCK = new Set(['div', 'p', 'li', 'tr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
export function textOfNode(n) {
    let out = '';
    (function walk(x) {
        if (typeof x === 'string') { out += x; return; }
        if (x.tag === 'br') { out += '\n'; return; }
        if (x.tag === 'script' || x.tag === 'style') return;
        if (BLOCK.has(x.tag) && out && !out.endsWith('\n')) out += '\n';
        x.children.forEach(walk);
        if (BLOCK.has(x.tag) && out && !out.endsWith('\n')) out += '\n';
    })(n);
    return out.replace(/\u00a0/g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
// a saved field's innerHTML as text
export const htmlText = (html) => (html == null ? '' : textOfNode(parseHtml(String(html))));
const isEditable = (n) => typeof n !== 'string' && String(n.attrs.contenteditable || '').toLowerCase() === 'true';
const elements = (n) => n.children.filter(c => typeof c !== 'string');
// how many of the positional fields a saved block of rows holds (what posEdits / posSels count on the page)
function countFields(root) {
    let edits = 0, selects = 0;
    (function walk(x) {
        if (typeof x === 'string') return;
        if (x.attrs && ('data-keyed' in x.attrs)) return;
        if (isEditable(x) && !('data-mirror' in x.attrs)) edits++;
        if (x.tag === 'select') selects++;
        x.children.forEach(walk);
    })(root);
    return { edits, selects };
}
// A row's fields in page order: labels, fields (text), selects (their saved value, taken in turn from `sel`), links.
function rowItems(row, sel) {
    const items = [];
    (function walk(x) {
        if (typeof x === 'string') return;
        if (x.tag === 'label') { const t = textOfNode({ tag: 'span', attrs: {}, children: x.children.filter(c => typeof c === 'string' || (c.tag !== 'input' && c.tag !== 'select')) }); if (t) items.push({ label: t }); x.children.forEach(c => { if (typeof c !== 'string' && c.tag === 'select') walk(c); }); return; }
        if (isEditable(x)) { items.push({ text: textOfNode(x), hidden: /\bhidden\b/.test(x.attrs.class || '') }); return; }
        if (x.tag === 'select') { items.push({ select: sel() }); return; }
        if (x.tag === 'a' && x.attrs.href) { items.push({ link: { name: textOfNode(x), href: x.attrs.href } }); return; }
        x.children.forEach(walk);
    })(row);
    return items;
}
// a card row (labels above fields): { "Policy Holder": "…", … }; a label used twice gets " (2)"
function labelled(items) {
    const out = {}; let label = '';
    items.forEach(it => {
        if (it.label !== undefined) { label = it.label.replace(/\s*\*$/, ''); return; }
        if (it.link) { (out.links = out.links || []).push(it.link); return; }
        const v = it.text !== undefined ? it.text : it.select;
        if (it.hidden && !v) return;   // an empty "Other: specify" box
        let k = label || 'Detail', n = 2;
        while (k in out) k = `${label || 'Detail'} (${n++})`;
        out[k] = v;
    });
    return out;
}
// a table row (columns): { [column]: value } — a column with more than one field (several dates) is a list
function columns(row, names, sel, textCols) {
    const out = {};
    elements(row).filter(c => c.tag === 'td' || c.tag === 'th').forEach((td, i) => {
        const items = rowItems(td, sel);
        const vals = items.filter(it => it.text !== undefined || it.select !== undefined).filter(it => !(it.hidden && !it.text)).map(it => (it.text !== undefined ? it.text : it.select));
        const links = items.filter(it => it.link).map(it => it.link);
        const name = names[i] || `col${i + 1}`;
        if (name === '-') return;
        if (textCols && textCols.includes(name)) { out[name] = textOfNode(td); return; }
        if (links.length) out[name + 'Links'] = links;
        if (!vals.length && !links.length) { if (!(name in out)) out[name] = ''; return; }
        if (vals.length) out[name] = vals.length === 1 ? vals[0] : vals;
    });
    return out;
}
const rowsOf = (root) => elements(root).filter(c => c.tag === 'tr' || c.tag === 'div');

// The rows saved as HTML, in the page order they sit in between the positional fields (see the dump in the README).
const CONTAINERS = {
    pass: { card: true },
    police: { card: true },
    bi: { card: true },
    pipum: { card: true },
    liens: { card: true },
    chrono: { cols: ['datesOfService', 'facility', 'nextAppointment', 'notes', '-'] },
    facs: { cols: ['facility', 'specialty', 'phone', 'email', 'datesOfTreatment', 'status', 'charges', '-'] },
    lit: { cols: ['taskType', 'party', 'dueDate', 'status', 'document', '-'] },
    fin: { cols: ['date', 'assignedTo', 'description', 'amount', '-'] },
    docs: { cols: ['category', 'summary', 'attachment', '-'], textCols: ['category'] },
    notes: { cols: ['date', 'staff', 'text', '-'] },
    tasks: { cols: ['date', 'staff', 'text', '-'] }
};
// Positional fields between the rows, in page order (index.html). Each run is [container that comes before it, names].
const RUNS = [
    [null, ['clientName', 'phone', 'targetSettlement', 'dateOfLoss', 'sol', 'caseTypeOther', 'dob', 'ssn', 'email', 'address',
        'emergencyName', 'emergencyPhone', 'emergencyRelationship', 'employer', 'jobTitle', 'narrative']],
    ['pass', []],
    ['police', []],
    [null, ['healthCarrier', 'healthMemberId', 'healthGroupNumber', 'subroAgency', 'subroLienHolder', 'subroClaimNumber', 'subroLienAmount']],
    ['bi', []], ['pipum', []], ['liens', []], ['chrono', []], ['facs', []],
    [null, ['otherTreatmentNotes', 'cvYear', 'cvMake', 'cvModel', 'cvPlate', 'cvOwner', 'cvDriver', 'tpYear', 'tpMake', 'tpModel', 'tpPlate',
        'tpOwner', 'tpDriver', 'tpOwnerContact', 'tpOwnerPolicy', 'tpCarrierPolicy', 'tpDriverContact', 'tpDriverInsurance',
        'litSol', 'complaintFiled', 'discoveryCutoff', 'trialDate']],
    ['lit', []], ['fin', []], ['docs', []], ['notes', []], ['tasks', []]
];
// The case's own dropdowns in content.sels, in page order: phase, case type, employment status, then the rows' (bi, pipum,
// liens, chrono, facs), the third party's "Driver Insured?", then the rows' (lit, fin, docs, notes, tasks). The list
// starts with the dropdowns above the editor (how many depends on the page: the program picker, the clock's zone), so
// it is found by the case type, which always follows the phase.
const CASE_TYPES = new Set(['MVA', 'Slip and Fall', 'Dog Bite', 'Premise Liability', 'Others']);
const SEL_BEFORE_TP = ['pass', 'police', 'bi', 'pipum', 'liens', 'chrono', 'facs'], SEL_AFTER_TP = ['lit', 'fin', 'docs', 'notes', 'tasks'];

export function caseFields(content) {
    const c = content && typeof content === 'object' ? content : {};
    const html = c.html && typeof c.html === 'object' ? c.html : {};
    const inputs = Array.isArray(c.inputs) ? c.inputs : [];
    const sels = Array.isArray(c.sels) ? c.sels.map(v => (v == null ? '' : String(v))) : [];
    const trees = {}, counts = {};
    Object.keys(CONTAINERS).forEach(k => { trees[k] = parseHtml(html[k] || ''); counts[k] = countFields(trees[k]); });
    // A case saved before the Report Type choice has no html.police: the page's own four police fields are positional there.
    const runs = html.police ? RUNS : RUNS.map(r => (r[0] === 'police' ? [null, ['policeAgency', 'policeReportNumber', 'policeOfficer', 'policeNarrative']] : r));

    // positional fields
    const pos = {}; let at = 0;
    runs.forEach(([cont, names]) => {
        if (cont) at += counts[cont].edits;
        names.forEach(n => { pos[n] = htmlText(inputs[at++]); });
    });

    // dropdowns
    let p = -1;
    for (let i = 0; i + 1 < sels.length; i++) if (CASE_TYPES.has(sels[i + 1])) { p = i; break; }
    const selAt = {};
    let s = p < 0 ? sels.length : p + 3;
    SEL_BEFORE_TP.forEach(k => { selAt[k] = s; s += counts[k].selects; });
    const tpInsured = p < 0 ? '' : sels[s] || ''; s += 1;
    SEL_AFTER_TP.forEach(k => { selAt[k] = s; s += counts[k].selects; });
    const taker = (k) => { let i = selAt[k]; return () => (i < sels.length ? sels[i++] : ''); };

    const rows = {};
    Object.keys(CONTAINERS).forEach(k => {
        const def = CONTAINERS[k], sel = taker(k);
        rows[k] = rowsOf(trees[k]).map(r => (def.card ? labelled(rowItems(r, sel)) : columns(r, def.cols, sel, def.textCols)));
    });
    // the Doc Hub: the category is the row's label cell, the files are its attachment links
    const documents = rows.docs.map(r => ({ category: r.category || '', summary: r.summary || '', files: r.attachmentLinks || [] }));
    rows.lit.forEach(r => { r.documents = r.documentLinks || []; delete r.documentLinks; delete r.document; });
    rows.chrono.forEach(r => { if (!Array.isArray(r.datesOfService)) r.datesOfService = r.datesOfService ? [r.datesOfService] : []; });   // one or more dates of service

    // keyed sections (saved by id): fixed fields as text; rows as card rows with their own dropdown values
    const keyed = {}, keyedRows = {};
    Object.entries(c.keyed && typeof c.keyed === 'object' ? c.keyed : {}).forEach(([id, v]) => {
        if (!v || typeof v !== 'object') return;
        if (typeof v.html === 'string') {
            const list = Array.isArray(v.sels) ? v.sels : []; let i = 0;
            keyedRows[id] = rowsOf(parseHtml(v.html)).map(r => labelled(rowItems(r, () => (i < list.length ? String(list[i++] == null ? '' : list[i - 1]) : ''))));
        } else if (v.fields && typeof v.fields === 'object') {
            const f = {}; Object.entries(v.fields).forEach(([k, x]) => { f[k] = htmlText(x); }); keyed[id] = f;
        }
    });
    const k = (id, f) => (keyed[id] && keyed[id][f]) || '';
    const police = html.police ? rows.police[0] || {} : { 'Responding Agency': pos.policeAgency, 'Report Number': pos.policeReportNumber, 'Reporting Officer': pos.policeOfficer, "Officer's Narrative Summary": pos.policeNarrative };

    return {
        clientName: pos.clientName,
        phase: p < 0 ? '' : sels[p],
        caseType: c.caseType || (p < 0 ? '' : sels[p + 1]),
        caseTypeOther: c.caseTypeOtherVisible ? htmlText(c.caseTypeOther) : '',
        attorney: String(c.attorney || ''), caseManager: String(c.caseManager || ''),
        phone: pos.phone, targetSettlement: pos.targetSettlement,
        dateOfLoss: String(c.dateOfLoss || pos.dateOfLoss || ''), sol: String(c.solBar || pos.sol || ''),
        critical: k('kx-critical', 'note'),
        profile: {
            dob: pos.dob, ssn: pos.ssn, email: pos.email, address: pos.address,
            emergencyContact: { name: pos.emergencyName, phone: pos.emergencyPhone, relationship: pos.emergencyRelationship },
            employer: pos.employer, jobTitle: pos.jobTitle, employmentStatus: p < 0 ? '' : sels[p + 2] || '',
            narrative: pos.narrative, incidentLocation: k('kf-incident-location', 'location'),
            nonEconomicDamages: k('kx-noneconomic', 'text')
        },
        police: {
            reportKind: k('kx-report-kind', 'kind') || 'Police Report',
            agency: police['Responding Agency'] || '', reportNumber: police['Report Number'] || '',
            officer: police['Reporting Officer'] || '', narrative: police["Officer's Narrative Summary"] || '', all: police
        },
        healthInsurance: { carrier: pos.healthCarrier, memberId: pos.healthMemberId, groupNumber: pos.healthGroupNumber },
        subrogation: { agency: pos.subroAgency, lienHolder: pos.subroLienHolder, claimNumber: pos.subroClaimNumber, lienAmount: pos.subroLienAmount },
        biClaims: rows.bi, pipUmClaims: rows.pipum, liens: rows.liens, passengers: rows.pass,
        chronology: rows.chrono, providers: rows.facs, otherTreatmentNotes: pos.otherTreatmentNotes,
        clientVehicle: { year: pos.cvYear, make: pos.cvMake, model: pos.cvModel, plate: pos.cvPlate, owner: pos.cvOwner, driver: pos.cvDriver },
        thirdPartyVehicle: { year: pos.tpYear, make: pos.tpMake, model: pos.tpModel, plate: pos.tpPlate, owner: pos.tpOwner, driver: pos.tpDriver,
            ownerContact: pos.tpOwnerContact, ownerPolicy: pos.tpOwnerPolicy, driverInsured: tpInsured, carrierPolicy: pos.tpCarrierPolicy,
            driverContact: pos.tpDriverContact, driverInsurance: pos.tpDriverInsurance },
        litigation: { sol: String(c.solLitigation || pos.litSol || ''), complaintFiled: String(c.complaintFiled || pos.complaintFiled || ''),
            discoveryCutoff: String(c.discoveryCutoff || pos.discoveryCutoff || ''), trialDate: String(c.trialDate || pos.trialDate || ''), tracker: rows.lit },
        caseCosts: rows.fin, documents, notes: rows.notes, tasks: rows.tasks,
        keyed, keyedRows
    };
}
