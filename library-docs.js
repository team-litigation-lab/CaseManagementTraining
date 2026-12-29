/* =========================================================
   📄 LIBRARY DOCUMENTS: the Training Library's Doc Hub documents, readable
   ---------------------------------------------------------
   A Training Library file's Doc Hub rows are one-line summaries in mock-cases.js
   (`docs: [{ cat, summary }]`, and each program's start state, `start.<program>.docs`).
   The course modules' activities send trainees into these files to read the
   retainer, the bills, the lien letters, the releases… so each row gets a
   👁 View document button that opens the document itself, drawn from the row's
   summary and the file's own facts (client, DOB, DOL, case number, carriers,
   claim numbers, providers, liens, attorney…):

     settlement release · retainer · itemized bill · medical provider ledger ·
     PIP payment log · case cost ledger · lien letter / payoff letter ·
     police report · medical record · intake · letters (LOR, LOP, demand,
     reduction, preservation, notices) · court filing · authorization / form ·
     anything else as a file document.

   Only facts in the summary or the file are used: a figure the file doesn't give
   is left out, never made up. A bill's lines add up to the balance it shows.
   A row with itemized `lines` (and `payments`) in mock-cases.js is drawn line by line, as the provider
   billed it: the billing errors the trainer key plants (a duplicate visit, visits before the accident, a
   charge for someone else, an unrelated item on a lien) are on the document, unmarked, for the trainee to find.
   Every document says it is a training document (fictional).

   Where it shows: any Doc Hub row whose text is a library summary, on a library
   file opened from the Training Library or the search (view only, a trainer's
   edit, a trainee's own copy) and on a trainee's saved case for that file
   (content.trainingLibraryId). A row with an uploaded file or a link keeps it,
   and gets no button. The button isn't part of the case: it is left out of what
   is saved (savedHtml), so it never makes a case "changed".

   window.lshLibraryDocs: { open(row), build(case, cat, summary), forRow(row), close(), refresh() }
   Checked by .github/scripts/library-docs.cjs.
   ========================================================= */
(function () {
    'use strict';
    const $id = (id) => document.getElementById(id);
    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const low = (s) => norm(s).toLowerCase();
    const cases = () => window.MOCK_CASES || [];
    const firm = () => window.MOCK_FIRM || { name: 'LSH Law Firm' };

    /* ---------- money, dates, words ---------- */
    const MONEY = /\$\s?(\d{1,3}(?:,\d{3})*(?:\.\d{2})?|\d+(?:\.\d{2})?)(?!\d)/g;
    const cents = (s) => { const m = /\$?\s?([\d,]+(?:\.\d+)?)/.exec(String(s || '')); return m ? Math.round(parseFloat(m[1].replace(/,/g, '')) * 100) : null; };
    const amountsIn = (s) => Array.from(String(s || '').matchAll(MONEY)).map(m => cents(m[1]));
    const money = (c) => c == null ? '' : '$ ' + (c < 0 ? '-' : '') + (Math.abs(c) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const DATE = /\b(\d{2}\/\d{2}\/\d{4})\b/g;
    const datesIn = (s) => Array.from(String(s || '').matchAll(DATE)).map(m => m[1]);
    const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
    const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
    function words(n) {
        n = Math.floor(n);
        if (n === 0) return 'Zero';
        const chunk = (x) => {
            let out = [];
            if (x >= 100) { out.push(ONES[Math.floor(x / 100)] + ' Hundred'); x %= 100; }
            if (x >= 20) { out.push(TENS[Math.floor(x / 10)] + (x % 10 ? '-' + ONES[x % 10] : '')); } else if (x) out.push(ONES[x]);
            return out.join(' ');
        };
        const parts = [];
        [[1e6, 'Million'], [1e3, 'Thousand'], [1, '']].forEach(([d, name]) => {
            const x = Math.floor(n / d) % 1000; if (x) parts.push(chunk(x) + (name ? ' ' + name : ''));
        });
        return parts.join(' ');
    }
    const inWords = (c) => `${words(c / 100)} and ${String(c % 100).padStart(2, '0')}/100 Dollars`;

    /* ---------- the file's facts ---------- */
    const nameKey = (s) => low(s).replace(/\(lop\)/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\b(inc|llc|p a|pa|the)\b/g, ' ').replace(/\s+/g, ' ').trim();
    function sameName(a, b) {
        const x = nameKey(a), y = nameKey(b);
        if (!x || !y) return false;
        return x === y || x.startsWith(y + ' ') || y.startsWith(x + ' ');
    }
    const facilityOf = (c, name) => (c.facilities || []).find(f => sameName(f.name, name)) || null;
    const lienOf = (c, name) => (c.liens || []).find(l => sameName(l.entity, name)) || (c.liens || []).find(l => nameKey(l.entity).split(' ').slice(0, 2).join(' ') === nameKey(name).split(' ').slice(0, 2).join(' ')) || null;
    const payerName = (entity) => norm(String(entity || '').split(/\s+[—–-]\s+/)[0]);
    const PAYER_TYPES = /HI Subro|ERISA|Medicare|Medicaid|Workers|Health/i;
    const pip = (c) => (c.pipum || []).find(p => /PIP|Med ?Pay/i.test(p.type)) || null;
    const caseWord = (c) => ({ MVA: 'motor vehicle collision', 'Slip and Fall': 'slip and fall', 'Premises Liability': 'premises incident', 'Dog Bite': 'dog bite', 'Medical Malpractice': 'medical care' }[c.caseType] || 'incident');
    // A property-damage-only file (MC-53: a parked, unoccupied car, no injury claim): its papers speak of the vehicle, not injuries.
    const pdOnly = (c) => { const i = c.injury || {}; return !!c.pdClaim && /^\s*no injury\b|property damage only|no injury claim/i.test(`${i.primary || ''} ${i.details || ''}`); };
    const parties = (c) => (c.parties || []);

    // What the file says this provider was paid, and by whom: the health plan's (or Medicare's, Medicaid's, the comp
    // carrier's) lien says what it paid to whom; the trainer key's ledger math ("X: $A – PIP $B – adjustment $C = $D")
    // says what PIP paid. Nothing else is assumed.
    function paymentsTo(c, fac) {
        const out = [];
        const all = c.facilities || [];
        (c.liens || []).forEach(l => {
            if (!PAYER_TYPES.test(l.type || '') && !/health|plan|medicare|medicaid/i.test(l.entity || '')) return;
            const n = String(l.notes || ''); if (!n) return;
            const mentions = all.filter(f => n.toLowerCase().includes(nameKey(f.name).split(' ').slice(0, 2).join(' ')) || n.includes(f.name));
            if (!mentions.some(f => f === fac)) return;
            const nm = fac.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const short = nm.split(/\s+/).slice(0, 2).join('\\s+');
            let amt = null, date = '', what = '';
            const listed = new RegExp('(?:' + nm + '|' + short + ')[^$;)]{0,40}\\$\\s?([\\d,]+\\.\\d{2})').exec(n);
            if (listed) amt = cents(listed[1]);
            else if (mentions.length === 1) { const p = /paid \$\s?([\d,]+\.\d{2})/.exec(n); if (p) amt = cents(p[1]); }
            if (amt == null) return;
            const d = /for the (\d{2}\/\d{2}\/\d{4}) ([a-z][a-z /-]+?) \(/i.exec(n);
            if (d) { date = d[1]; what = d[2]; }
            out.push({ payer: payerName(l.entity), amount: amt, date, what, kind: l.type });
        });
        (c.key || []).forEach(k => {
            const re = /([A-Z][\w&.' ]+?): \$([\d,]+\.\d{2}) – PIP \$([\d,]+\.\d{2}) – (adjustment|provider discount) \$([\d,]+\.\d{2}) = \$([\d,]+\.\d{2})/g;
            let m; while ((m = re.exec(k))) {
                if (!sameName(fac.name, m[1]) && !nameKey(fac.name).startsWith(nameKey(m[1]))) continue;
                const p = pip(c);
                out.push({ payer: (p ? p.carrier : 'PIP carrier') + ' (PIP)', amount: cents(m[3]), kind: 'PIP', total: cents(m[2]), adj: cents(m[5]), adjLabel: m[4], bal: cents(m[6]) });
            }
        });
        return out;
    }

    /* ---------- pieces of a page ---------- */
    const kv = (rows) => '<table class="ld-kv">' + rows.filter(r => r && r[1] != null && String(r[1]).trim() !== '').map(r => `<tr><th>${esc(r[0])}</th><td>${r[2] ? r[1] : esc(r[1])}</td></tr>`).join('') + '</table>';
    const p = (t) => `<p>${t}</p>`;
    const h = (t) => `<h3 class="ld-h">${esc(t)}</h3>`;
    const firmHead = () => { const f = firm(); return `<header class="ld-lh ld-firm"><div class="ld-lh-name">${esc(f.name)}</div><div class="ld-lh-sub">Legal Support Help · Personal Injury${f.mainLine ? ' · Tel. ' + esc(f.mainLine) : ''}${f.fax ? ' · Fax ' + esc(f.fax) : ''}</div></header>`; };
    const orgHead = (name, sub) => `<header class="ld-lh"><div class="ld-lh-name">${esc(name)}</div>${sub ? `<div class="ld-lh-sub">${esc(sub)}</div>` : ''}</header>`;
    const title = (t, sub) => `<div class="ld-title">${esc(t)}</div>${sub ? `<div class="ld-subtitle">${esc(sub)}</div>` : ''}`;
    const sig = (who, role, signed, date) => `<div class="ld-sig"><div class="ld-sig-line">${signed && who ? `<span class="ld-script">${esc(who)}</span>` : '&nbsp;'}</div><div class="ld-sig-who">${esc(who || '')}${role ? `<span>${esc(role)}</span>` : ''}</div>${date !== undefined ? `<div class="ld-sig-date">Date: <b>${esc(date || '____________')}</b></div>` : ''}</div>`;
    const reLine = (c, extra) => kv([['Client', c.client.name], ['Date of birth', c.client.dob], ['Date of loss', c.dateOfLoss], ['Our file', c.caseNumber]].concat(extra || []));
    const sentences = (s) => norm(s).split(/(?<=[.;])\s+(?=[A-Z(])(?<!\b(?:Atty|Ofc|Hon|Dr|Mr|Mrs|Ms|Inc|Jr|Sr|St|No|Co|ret|P\.A|vs?|[A-Z])\.\s+)/).filter(Boolean);
    function table(head, rows, foot, attrs) {
        return `<table${attrs || ' class="ld-tab"'}><thead><tr>${head.map(x => `<th>${esc(x)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr${r.attrs || ''}>${r.cells.map((x, i) => `<td${r.num && r.num.includes(i) ? ' class="n"' : ''}>${x}</td>`).join('')}</tr>`).join('')}</tbody>${foot ? `<tfoot>${foot}</tfoot>` : ''}</table>`;
    }
    const ins = (c) => {
        const rows = [];
        if (c.health && c.health.carrier) rows.push(['Health plan', c.health.carrier + (c.health.memberId ? ' · Member ID ' + c.health.memberId : '')]);
        const pp = pip(c); if (pp) rows.push(['Auto (' + pp.type + ')', pp.carrier + (pp.claim ? ' · Claim ' + pp.claim : '') + (pp.limits ? ' · Limit ' + pp.limits : '')]);
        return rows;
    };

    /* ---------- the documents ---------- */
    const B = {};

    // ✍ Settlement release
    B.release = (c, s) => {
        const m = /Settlement release \(([^)]+)\),\s*(.+?),\s*claim\s+([^:]+):\s*(\$\s?[\d,.]+),\s*dated\s+(\d{2}\/\d{2}\/\d{4})/i.exec(s);
        let type = m ? m[1] : (/\bUM|UIM\b/.test(s) ? 'UM' : /\bBI\b/.test(s) ? 'BI' : '');
        const amt = m ? cents(m[4]) : (amountsIn(s)[0] != null ? amountsIn(s)[0] : null);
        const date = m ? m[5] : (datesIn(s)[0] || '');
        const um = /UM|UIM/i.test(type);
        const pol = um ? (c.pipum || []).find(x => /UM|UIM/i.test(x.type)) : (c.bi || [])[0];
        const carrier = m ? m[2] : (pol ? pol.carrier : '');
        const claim = m ? m[3].trim() : (pol ? pol.claim : '');
        const unsigned = /not (yet )?signed|unsigned|draft/i.test(s) && !/^signed/i.test(s);
        const insured = pol && pol.holder ? pol.holder : '';
        const what = um ? 'Uninsured / Underinsured Motorist (UM/UIM) claim under the policy issued to the Releasor' : 'bodily injury claim';
        const sum = amt != null ? `the sum of <b>${esc(inWords(amt))} (${esc(money(amt))})</b>` : 'the settlement sum stated in the settlement agreement';
        return `${firmHead()}${title(um ? 'Release of UM/UIM Claim' : 'Release of All Claims', type ? `Settlement release (${type})` : 'Settlement release')}
            ${kv([['Releasor', `${c.client.name}, ${c.client.address || ''}`.replace(/, $/, '')], ['Releasee(s)', um ? carrier : [insured, carrier].filter(Boolean).join(', and its insurer ')], ['Insurer', carrier], ['Claim number', claim], ['Adjuster', pol && pol.adjuster], ['Date of loss', c.dateOfLoss], ['Settlement amount', amt != null ? money(amt) : ''], ['Dated', date]])}
            ${h('Release')}
            ${p(`For and in consideration of ${sum}, the receipt of which is acknowledged, the Releasor, <b>${esc(c.client.name)}</b>, releases and forever discharges ${esc(um ? carrier : [insured, carrier].filter(Boolean).join(' and '))} from any and all claims, demands and causes of action arising from the ${esc(caseWord(c))} of <b>${esc(c.dateOfLoss)}</b>${um ? `, under the ${esc(what)}` : ''}, claim no. <b>${esc(claim)}</b>.`)}
            ${p('This is a compromise of a disputed claim. Payment is not an admission of liability by anyone released. The Releasor is responsible for any lien, subrogation interest or bill arising from the injuries claimed, which is to be satisfied from the settlement proceeds.')}
            ${p('The Releasor has read this release, has had the advice of counsel, and signs it voluntarily. This is the entire agreement; its terms are contractual and not a mere recital.')}
            ${unsigned ? '<div class="ld-stamp ld-stamp-open">NOT SIGNED YET</div>' : '<div class="ld-stamp">EXECUTED</div>'}
            <div class="ld-sigs">${sig(c.client.name, 'Releasor', !unsigned, unsigned ? '' : date)}${sig(c.attorney, 'Approved as to form, ' + firm().name, !unsigned, unsigned ? '' : date)}</div>
            ${norm(s).length && !m ? p(`<i>${esc(s)}</i>`) : ''}`;
    };

    // ✍ Retainer (contingency fee agreement), with the fee as the file gives it
    let tiers = null;
    function firmTiers() {
        if (tiers) return tiers;
        let pre = null, suit = null;
        cases().forEach(c => [c].concat(Object.values(c.start || {})).forEach(st => (st.docs || []).forEach(d => {
            const s = d.summary || '';
            let m = /(\d+%) tier applies, not the (\d+⅓?%) pre-suit rate/.exec(s); if (m) { suit = suit || m[1]; pre = pre || m[2]; }
            m = /attorney fee (\d+⅓?%)\. (?:Both claims )?[Ss]ettled before suit/.exec(s); if (m) pre = pre || m[1];
            m = /attorney fee (\d+⅓?%)\. A lawsuit was filed/.exec(s); if (m) suit = suit || m[1];
        })));
        tiers = { pre, suit };
        return tiers;
    }
    B.retainer = (c, s, ctx) => {
        const f = firm();
        const date = datesIn(s)[0] || '';
        const signer = (/signed by (?:the (?:mother|father), )?([A-Z][\w.'-]+(?: [A-Z][\w.'-]+)*)(?: as ([^.,;]+))?/.exec(s) || []);
        const flat = /flat one-third|flat 33⅓%/i.test(s);
        const rate = (/attorney fee (\d+⅓?%)/.exec(s) || [])[1];
        const tiered = /tier|suit/i.test(s) && !flat;
        let fee;
        if (flat) fee = table(['Stage of the claim', 'Attorney\'s fee'], [{ cells: ['Before or after a lawsuit is filed (flat)', '<b>33⅓% (one-third)</b> of the gross recovery'] }]);
        else if (tiered) {
            const t = firmTiers();
            const pre = (ctx.baseRate && ctx.baseRate !== t.suit ? ctx.baseRate : null) || (rate && rate !== t.suit ? rate : null) || t.pre;
            const suit = (rate && rate !== pre ? rate : null) || t.suit;
            fee = table(['Stage of the claim', 'Attorney\'s fee'], [
                { cells: ['Settled before a lawsuit is filed (pre-suit tier)', pre ? `<b>${esc(pre)}</b> of the gross recovery` : 'The pre-suit percentage of the gross recovery'] },
                { cells: ['Once a lawsuit is filed (suit tier, a higher percentage)', suit ? `<b>${esc(suit)}</b> of the gross recovery` : 'The higher suit percentage of the gross recovery'] }]);
        } else if (rate) fee = table(['Stage of the claim', 'Attorney\'s fee'], [{ cells: ['All stages', `<b>${esc(rate)}</b> of the gross recovery`] }]);
        else fee = p('<b>Attorney\'s fee:</b> a contingency fee, a percentage of the gross recovery, as set in the fee schedule the Client signed. No recovery, no fee.');
        const special = sentences(s).filter(x => !/attorney fee|percentage of the gross recovery/i.test(x));
        // the claim follows the file: injuries, or (a property-damage-only file) the vehicle
        const pd = pdOnly(c), cw = esc(caseWord(c)), dol = esc(c.dateOfLoss);
        const claim = pd ? `Property damage to the Client's vehicle from the ${caseWord(c)} of ${c.dateOfLoss} (no injury claim)` : `Injuries from the ${caseWord(c)} of ${c.dateOfLoss}`;
        const represent = pd
            ? `The Client retains <b>${esc(f.name)}</b> to represent the Client on the claim for property damage to the Client's vehicle (repair or total-loss value, towing and storage, and rental or loss of use) arising from the ${cw} of <b>${dol}</b>. The Client reports no injury from it; a personal injury claim is not part of this agreement unless it is amended in writing.`
            : `The Client retains <b>${esc(f.name)}</b> to represent the Client on all claims for personal injury arising from the ${cw} of <b>${dol}</b>.`;
        const liens = pd ? 'Case costs the firm advances are repaid from the recovery and listed on the closing statement. A lienholder\'s payoff on the vehicle and other claims against the recovery are paid from the Client\'s share, as shown on the closing statement the Client approves and signs.'
            : 'Case costs the firm advances are repaid from the recovery and listed on the closing statement. Medical bills, liens and other claims against the recovery are paid from the Client\'s share, as shown on the closing statement the Client approves and signs.';
        const authority = pd ? 'The Client authorizes the firm to obtain the police report, repair estimates, photos, valuation, towing, storage and rental records, to negotiate, and to communicate with insurers, the repair shop and the lienholder. No settlement is made without the Client\'s consent.'
            : 'The Client authorizes the firm to obtain medical records and bills, to negotiate, and to communicate with insurers and lien holders. No settlement is made without the Client\'s consent.';
        return `${firmHead()}${title('Contingency Fee Agreement', 'Retainer and authority to represent')}
            ${kv([['Client', c.client.name], ['Address', c.client.address], ['Date of birth', c.client.dob], ['Claim', claim], ['Attorney', c.attorney], ['Firm file', c.caseNumber], [/not (yet )?signed/i.test(s) ? 'Sent for signature' : 'Date signed', date]])}
            ${h('1. Representation')}${p(represent)}
            ${h('2. Attorney\'s fee')}${fee}
            ${p('The fee is figured on the gross recovery (every settlement or award, before costs and liens). If there is no recovery, no fee is owed.')}
            ${h('3. Costs and liens')}${p(liens)}
            ${h('4. Authority')}${p(authority)}
            ${special.length ? h('Special provisions on file') + '<ul class="ld-ul">' + special.map(x => `<li>${esc(x)}</li>`).join('') + '</ul>' : ''}
            <div class="ld-sigs">${sig(signer[1] || c.client.name, signer[1] ? 'For the Client' + (signer[2] ? ', as ' + signer[2] : '') : 'Client', /not (yet )?signed|sent by e-sign/i.test(s) ? false : true, /not (yet )?signed/i.test(s) ? '' : date)}${sig(c.attorney, f.name, !/not (yet )?signed/i.test(s), /not (yet )?signed/i.test(s) ? '' : date)}</div>`;
    };

    // 🧾 Itemized statement from a provider
    B.bill = (c, s, ctx) => {
        const m = /^(.+?): itemized statement(?: as of (\d{2}\/\d{2}\/\d{4}))?, DOS (\d{2}\/\d{2}\/\d{4})(?: – (\d{2}\/\d{2}\/\d{4}))?\. Balance shown: (\$\s?[\d,.]+)/.exec(norm(s));
        if (!m) return B.billing(c, s);
        const [, prov, asOf, from, to, balS] = m;
        const bal = cents(balS), fac = facilityOf(c, prov);
        const item = itemized(ctx, s);
        if (item && item.lines.some(l => l.charge != null)) return billLines(c, prov, asOf, from + (to ? ' – ' + to : ''), bal, fac, item);
        const chg = fac && cents(fac.charges) != null && cents(fac.charges) >= bal ? cents(fac.charges) : bal;
        const rows = [], range = from + (to ? ' – ' + to : '');
        const ch = (c.chrono || []).find(x => sameName(x.facility, prov));
        rows.push({ cells: [esc(range), `Medical services${fac && fac.specialty ? ' (' + esc(fac.specialty) + ')' : ''}, dates of service ${esc(range)}${ch && ch.dos && ch.dos.length ? ': visits on file ' + esc(ch.dos.join(', ')) : ''}`, money(chg), ''], num: [2, 3], attrs: ` data-ld-charge="${chg}"` });
        let room = chg - bal;
        const pays = fac ? paymentsTo(c, fac) : [];
        const pipBreak = pays.find(x => x.kind === 'PIP' && x.total === chg && x.bal === bal);
        if (pipBreak) {
            rows.push({ cells: ['', 'Payment: ' + esc(pipBreak.payer), '', money(pipBreak.amount)], num: [2, 3], attrs: ` data-ld-credit="${pipBreak.amount}"` });
            rows.push({ cells: ['', esc(pipBreak.adjLabel === 'adjustment' ? 'Adjustment' : 'Provider discount'), '', money(pipBreak.adj)], num: [2, 3], attrs: ` data-ld-credit="${pipBreak.adj}"` });
            room = 0;
        } else {
            pays.filter(x => x.kind !== 'PIP').forEach(x => {
                if (x.amount > room) return;   // a statement printed before the payment doesn't show it
                rows.push({ cells: [esc(x.date || ''), `Payment: ${esc(x.payer)}${x.what ? ' (' + esc(x.what) + ')' : ''}`, '', money(x.amount)], num: [2, 3], attrs: ` data-ld-credit="${x.amount}"` });
                room -= x.amount;
            });
            if (room > 0) rows.push({ cells: ['', 'Insurance payments and adjustments posted', '', money(room)], num: [2, 3], attrs: ` data-ld-credit="${room}"` });
        }
        const lop = (c.liens || []).find(l => /LOP|letter of protection/i.test(l.entity + ' ' + l.notes) && sameName(l.entity, prov));
        const payers = rows.filter(r => /^Payment: /.test(r.cells[1])).map(r => r.cells[1].replace(/^Payment: /, ''));
        return `${orgHead(prov, (fac && fac.specialty ? fac.specialty + ' · ' : '') + 'Patient Accounts' + (fac && fac.email ? ' · ' + fac.email : ''))}${title('Itemized Statement', asOf ? 'Statement as of ' + asOf : '')}
            ${kv([['Patient', c.client.name], ['Date of birth', c.client.dob], ['Address', c.client.address], ['Date of injury', c.dateOfLoss], ['Dates of service', range], ['Statement date', asOf], ['Responsible party', lop ? `Letter of Protection: ${firm().name} (${c.attorney})` : '']].concat(ins(c)))}
            ${table(['Date', 'Description', 'Charges', 'Payments / credits'], rows, `<tr><td></td><td><b>Balance due</b></td><td></td><td class="n"><b>${money(bal)}</b></td></tr>`, ` class="ld-tab ld-bill" data-ld-balance="${bal}"`)}
            ${payers.length ? p('<b>Paid on this account:</b> ' + payers.join('; ') + '.') : ''}
            ${bal === 0 ? '<div class="ld-stamp">PAID · $ 0.00 DUE</div>' : `<div class="ld-due">Amount due: <b>${money(bal)}</b></div>`}`;
    };

    // A row's itemized lines, when the file gives them (`lines` and `payments` on the Doc Hub row in mock-cases.js):
    // the statement then shows each line as the provider billed it, errors included. Nothing is marked: the trainee finds them.
    const itemized = (ctx, s) => {
        const r = ctx && ctx.row;
        return r && Array.isArray(r.lines) && r.lines.length && norm(r.summary).includes(norm(s)) ? r : null;
    };
    const dollars = (n) => Math.round(Number(n) * 100);
    function billLines(c, prov, asOf, range, bal, fac, item) {
        const rows = item.lines.map(l => ({ cells: [esc(l.date), esc(l.code || ''), esc(l.desc), money(dollars(l.charge)), ''], num: [3, 4], attrs: ` data-ld-charge="${dollars(l.charge)}"` }))
            .concat((item.payments || []).map(x => ({ cells: [esc(x.date || ''), '', esc(x.desc), '', money(dollars(x.amount))], num: [3, 4], attrs: ` data-ld-credit="${dollars(x.amount)}"` })));
        const chg = item.lines.reduce((a, l) => a + dollars(l.charge), 0), cr = (item.payments || []).reduce((a, x) => a + dollars(x.amount), 0);
        const lop = (c.liens || []).find(l => /LOP|letter of protection/i.test(l.entity + ' ' + l.notes) && sameName(l.entity, prov));
        const payers = (item.payments || []).filter(x => /^Payment: /.test(x.desc)).map(x => esc(x.desc.replace(/^Payment: /, '')));
        return `${orgHead(prov, (fac && fac.specialty ? fac.specialty + ' · ' : '') + 'Patient Accounts' + (fac && fac.email ? ' · ' + fac.email : ''))}${title('Itemized Statement', asOf ? 'Statement as of ' + asOf : '')}
            ${kv([['Patient', c.client.name], ['Date of birth', c.client.dob], ['Address', c.client.address], ['Date of injury', c.dateOfLoss], ['Dates of service', range], ['Statement date', asOf], ['Responsible party', lop ? `Letter of Protection: ${firm().name} (${c.attorney})` : '']].concat(ins(c)))}
            ${table(['Date', 'Code', 'Description', 'Charges', 'Payments / credits'], rows,
                `<tr><td colspan="3"><b>Totals</b></td><td class="n"><b>${money(chg)}</b></td><td class="n"><b>${money(cr)}</b></td></tr><tr><td colspan="3"><b>Balance due</b></td><td></td><td class="n"><b>${money(bal)}</b></td></tr>`,
                ` class="ld-tab ld-bill ld-lines" data-ld-balance="${bal}"`)}
            ${payers.length ? p('<b>Paid on this account:</b> ' + payers.join('; ') + '.') : ''}
            ${bal === 0 ? '<div class="ld-stamp">PAID · $ 0.00 DUE</div>' : `<div class="ld-due">Amount due: <b>${money(bal)}</b></div>`}`;
    }

    // 🧾 Bills on file with no itemized statement (a list from the file's providers)
    B.billing = (c, s) => {
        const named = (c.facilities || []).filter(f => s.includes(f.name) || s.includes(f.name.split(' ')[0] + ' ' + (f.name.split(' ')[1] || '')));
        const facs = /every provider|all bills|specials/i.test(s) || !named.length ? (c.facilities || []) : named;
        const total = amountsIn(s)[0];
        const sum = facs.reduce((a, f) => a + (cents(f.charges) || 0), 0);
        const show = total == null || sum === total;
        const rows = facs.map(f => ({ cells: [esc(f.name), esc(f.specialty === 'Other' ? (f.specialtyOther || '') : f.specialty || ''), esc(f.dates || ''), show ? money(cents(f.charges)) : ''], num: [3] }));
        return `${firmHead()}${title('Medical Bills on File', 'Billing summary')}${reLine(c)}
            ${table(['Provider', 'Specialty', 'Dates of service', show ? 'Charges' : ''], rows, `<tr><td colspan="3"><b>Total medical specials</b></td><td class="n"><b>${money(total != null ? total : sum)}</b></td></tr>`)}
            ${sentences(s).map(x => p(esc(x))).join('')}`;
    };

    // 📒 Medical provider ledger (charges, payments and balances by provider)
    B.ledger = (c, s) => {
        const body = norm(s).replace(/^Medical provider ledger:\s*/i, '');
        const total = cents((/Total on file (\$\s?[\d,.]+)/.exec(body) || [])[1]);
        const items = body.split(/\. Total on file/)[0].split(/\s*·\s*/).map(x => { const m = /^(.+?)\s+(\$\s?[\d,.]+)$/.exec(x.trim()); return m ? { name: m[1], bal: cents(m[2]) } : null; }).filter(Boolean);
        let tc = 0, tp = 0, tb = 0;
        const rows = items.map(it => {
            const fac = facilityOf(c, it.name);
            const chg = fac && cents(fac.charges) >= it.bal ? cents(fac.charges) : it.bal;
            const pays = fac ? paymentsTo(c, fac).filter(x => (x.kind === 'PIP' ? x.total === chg && x.bal === it.bal : x.amount <= chg - it.bal)) : [];
            tc += chg; tp += chg - it.bal; tb += it.bal;
            return { cells: [esc(it.name), esc(fac ? fac.dates : ''), money(chg), money(chg - it.bal), esc(pays.map(x => x.payer + ' ' + money(x.amount)).join('; ') || '—'), `<b>${money(it.bal)}</b>`], num: [2, 3, 5], attrs: ` data-ld-line="${it.bal}"` };
        });
        return `${firmHead()}${title('Medical Provider Ledger', 'Charges, PIP and health insurance payments and adjustments by provider')}${reLine(c, ins(c))}
            ${table(['Provider', 'Dates of service', 'Charges', 'Payments & adjustments', 'Paid by (on file)', 'Balance'], rows, `<tr><td colspan="2"><b>Total on file</b></td><td class="n">${money(tc)}</td><td class="n">${money(tp)}</td><td></td><td class="n"><b>${money(total != null ? total : tb)}</b></td></tr>`, ` class="ld-tab ld-ledger" data-ld-total="${total != null ? total : tb}"`)}`;
    };

    // 🚗 PIP payment log
    B.piplog = (c, s) => {
        const m = /PIP payment log,\s*(.+?)\s*\(([^)]*)\):\s*(\d+) payments?,\s*(\$\s?[\d,.]+) of the (\$\s?[\d,.]+) limit/i.exec(s);
        const pp = pip(c) || {};
        const carrier = m ? m[1] : pp.carrier, n = m ? +m[3] : null, paid = m ? cents(m[4]) : null, lim = m ? cents(m[5]) : cents(pp.limits);
        const left = paid != null && lim != null ? lim - paid : null;
        return `${orgHead(carrier || 'PIP carrier', 'Personal Injury Protection · Claims')}${title('PIP Payment Log', m ? m[2] : '')}
            ${kv([['Insured / claimant', pp.holder || c.client.name], ['Claimant DOB', c.client.dob], ['Claim number', pp.claim], ['Date of loss', c.dateOfLoss], ['Attorney', `${c.attorney}, ${firm().name}`]])}
            ${!m ? table(['', 'Amount'], [{ cells: ['PIP limit', esc(money(lim) || 'As on the policy')], num: [1] }, { cells: ['Benefits paid', 'Each payment as logged by the carrier'], num: [1] }]) : table(['', 'Amount'], [
                { cells: ['PIP limit', money(lim)], num: [1] },
                { cells: [`Benefits paid (${n} payment${n === 1 ? '' : 's'})`, money(paid)], num: [1] },
                { cells: [left != null && left <= 0 ? 'Remaining benefits (the limit is exhausted)' : 'Remaining benefits', money(left != null ? Math.max(0, left) : null)], num: [1] }])}
            ${!m ? sentences(s).map(x => p(esc(x))).join('') : ''}
            ${left != null && left < 0 ? p(`Payments total ${esc(money(paid))}, ${esc(money(-left))} more than the ${esc(money(lim))} limit.`) : ''}
            ${p('Payments are made to the medical providers named on the claim; each provider\'s share appears on its own ledger. PIP benefits are not a lien on the recovery.')}`;
    };

    // 💵 Case cost ledger / invoice
    B.costs = (c, s) => {
        const body = norm(s).replace(/^Case cost ledger:\s*/i, '');
        const total = cents((/Total (\$\s?[\d,.]+)/.exec(body) || [])[1]);
        const items = body.split(/\. Total \$/)[0].split(/\s*·\s*/).map(x => { const m = /^(.+?)\s+(\$\s?[\d,.]+)$/.exec(x.trim()); return m ? { what: m[1], amt: cents(m[2]) } : null; }).filter(Boolean);
        const tail = (/Total \$\s?[\d,.]+\.\s*(.*)$/.exec(body) || [])[1] || '';
        const rows = items.map(it => { const fin = (c.finance || []).find(f => low(f.desc) === low(it.what)); return { cells: [esc(fin ? fin.date : ''), esc(it.what), esc(fin ? fin.staff : ''), money(it.amt)], num: [3], attrs: ` data-ld-line="${it.amt}"` }; });
        return `${firmHead()}${title('Case Cost Ledger', 'Costs advanced by the firm')}${reLine(c)}
            ${table(['Date', 'Cost', 'Entered by', 'Amount'], rows, `<tr><td></td><td colspan="2"><b>Total costs advanced</b></td><td class="n"><b>${money(total)}</b></td></tr>`, ` class="ld-tab ld-costs" data-ld-total="${total}"`)}
            ${tail ? p(esc(tail)) : ''}`;
    };

    // 📨 Lien letter / payoff letter / final demand / reduction letter, from the lien holder
    const RIGHTS = {
        'HI Subro': 'Under the terms of the member\'s health plan, the plan is entitled to reimbursement of the benefits it paid for injuries caused by a third party, from any settlement, judgment or other recovery. Please protect this interest and do not disburse the funds without contacting us.',
        'ERISA Plan': 'The plan is a self-funded employee benefit plan governed by ERISA. Under the plan document, the plan is entitled to first-priority reimbursement from any recovery for the injuries, before any other distribution. Please protect this interest.',
        'Medicare': 'Under the Medicare Secondary Payer Act (42 U.S.C. § 1395y(b)(2)), Medicare has a statutory right to recover its conditional payments from the settlement. Medicare must be repaid within 60 days of receipt of the settlement funds.',
        'Medicaid / State': 'The State Medicaid agency has a statutory lien on the recipient\'s recovery for the medical assistance it paid. The lien must be satisfied before the funds are disbursed.',
        'Child Support': 'This lien is filed under state law against the obligor\'s personal injury recovery. It attaches to the client\'s net proceeds and must be paid before any disbursement to the client.',
        'Funding': 'Under the funding agreement the client signed, the amount owed is repaid from the recovery before the client\'s net is disbursed. The payoff grows each month and is good only through the date stated.',
        'Workers\' Comp': 'Under the workers\' compensation statute, the carrier has a lien on the employee\'s third-party recovery for the benefits it paid.',
        'Attorney Lien': 'Prior counsel asserts a lien on the recovery for the costs it advanced and for the reasonable value of its work on the claim before its representation ended. The lien is to be resolved before the funds are disbursed.',
        'Medical Lien': 'Treatment was provided under a Letter of Protection: the balance is to be paid from the settlement.'
    };
    function itemize(c, l, amt) {
        const n = String(l.notes || '');
        const list = /\(([^)]*\$[^)]*)\)/.exec(n);
        if (list) {
            const rows = list[1].split(/;\s*/).map(x => { const m = /^(.+?)\s+\$\s?([\d,]+\.\d{2})$/.exec(x.trim()); return m ? { who: m[1], amt: cents(m[2]) } : null; });
            if (rows.every(Boolean) && rows.reduce((a, r) => a + r.amt, 0) === amt) return rows.map(r => { const f = facilityOf(c, r.who); return { cells: [esc(f ? f.name : r.who), esc(f ? f.dates : ''), money(r.amt)], num: [2] }; });
        }
        const facs = (c.facilities || []).filter(f => n.includes(f.name));
        const d = /for the (\d{2}\/\d{2}\/\d{4}) ([a-z][a-z /-]+?) \(/i.exec(n);
        if (facs.length === 1) return [{ cells: [esc(facs[0].name) + (d ? ' — ' + esc(d[2]) : ''), esc(d ? d[1] : facs[0].dates), money(amt)], num: [2] }];
        return [{ cells: ['Accident-related benefits paid', esc(c.dateOfLoss ? 'From ' + c.dateOfLoss : ''), money(amt)], num: [2] }];
    }
    B.lien = (c, s, ctx) => {
        const t = norm(s);
        const m = /^(.+?):\s*(lien letter|payoff letter)(?:,\s*good through (\d{2}\/\d{2}\/\d{4}))?:\s*(\$\s?[\d,.]+)/i.exec(t);
        let entity = m ? m[1] : '', amt = m ? cents(m[4]) : amountsIn(t)[0], thru = m ? m[3] : ((/good through (\d{2}\/\d{2}\/\d{4})/.exec(t) || [])[1] || '');
        let l = entity ? lienOf(c, entity) : null;
        if (!l) l = (c.liens || []).find(x => (/medicare/i.test(t) && /medicare/i.test(x.type + x.entity)) || (/medicaid/i.test(t) && /medicaid/i.test(x.type + x.entity)) || (x.entity && t.includes(x.entity.split(' ')[0]))) || null;
        if (!entity) entity = l ? l.entity : (/^([A-Z][\w&.' ]+?)\s+(?:reduction|lien|final|payoff|reimbursement)/.exec(t) || [])[1] || (/medicare/i.test(t) ? 'Medicare' : /medicaid/i.test(t) ? 'Medicaid' : 'Lien holder');
        if (amt == null && l) amt = cents(l.amount);
        const type = l ? l.type : /medicare/i.test(t) ? 'Medicare' : /medicaid/i.test(t) ? 'Medicaid / State' : /funding/i.test(t) ? 'Funding' : /\bfees?\b.*\bwork\b|prior counsel|representation/i.test(t) ? 'Attorney Lien' : 'HI Subro';
        const reqSent = (/reduction request sent (\d{2}\/\d{2}\/\d{4})/.exec(t) || [])[1] || '';
        const payoff = /payoff/i.test(t) || type === 'Funding';
        const reduction = /reduction letter|→/.test(t);
        const final = /final demand/i.test(t);
        const date = datesIn(t).filter(d => d !== thru && d !== ((/reduction request sent (\d{2}\/\d{2}\/\d{4})/.exec(t) || [])[1]))[0] || '';
        const parts = String(entity).split(/\s+[—–]\s+/);
        const n = l ? String(l.notes || '') : '';
        const cause = (/Cause No\.\s*([\w-]+)/.exec(n) || [])[1];
        const member = c.health && c.health.memberId && c.health.carrier && sameName(payerName(entity), c.health.carrier) ? c.health.memberId : '';
        let rows;
        if (payoff) {
            const adv = Array.from(n.matchAll(/\$\s?([\d,]+\.\d{2}) (?:to [^.]*? )?on (\d{2}\/\d{2}\/\d{4})/g)).map(x => ({ amt: cents(x[1]), date: x[2] }));
            if (!adv.length) { const a = /advanced \$\s?([\d,]+\.\d{2})/.exec(n); const ds = (/\(([^)]*\d{2}\/\d{2}\/\d{4}[^)]*)\)/.exec(n) || [])[1]; if (a) adv.push({ amt: cents(a[1]), date: ds || '' }); }
            const advSum = adv.reduce((a, x) => a + x.amt, 0);
            rows = adv.map(x => ({ cells: ['Funds advanced to the client', esc(x.date), money(x.amt)], num: [2] }));
            if (amt != null && advSum && amt >= advSum) rows.push({ cells: ['Use fees and charges accrued under the agreement', esc(thru ? 'Through ' + thru : ''), money(amt - advSum)], num: [2] });
            if (!rows.length && amt != null) rows = [{ cells: ['Payoff amount', esc(thru ? 'Through ' + thru : ''), money(amt)], num: [2] }];
        } else if (reduction) {
            const r = /\(\$\s?([\d,.]+)\s*→\s*\$\s?([\d,.]+)\)/.exec(t);
            rows = r ? [{ cells: ['Lien amount before the reduction', '', money(cents(r[1]))], num: [2] }, { cells: ['Reduction agreed', esc(date), money(cents(r[1]) - cents(r[2]))], num: [2] }, { cells: ['<b>Reduced amount to be paid</b>', '', `<b>${money(cents(r[2]))}</b>`], num: [2] }] : [];
            amt = r ? cents(r[2]) : amt;
        } else if (itemized(ctx, s) && itemized(ctx, s).lines.some(x => x.paid != null)) {
            rows = itemized(ctx, s).lines.map(x => ({ cells: [esc(x.desc), esc(x.date), money(dollars(x.paid))], num: [2], attrs: ` data-ld-paid="${dollars(x.paid)}"` }));
        } else rows = l && amt != null ? itemize(c, l, amt) : (amt != null ? [{ cells: [final ? 'Conditional payments (final demand)' : 'Benefits paid / amount claimed', '', money(amt)], num: [2] }] : []);
        const heading = payoff ? 'Payoff Letter' : reduction ? 'Lien Reduction' : final ? 'Final Demand' : type === 'Child Support' ? 'Notice of Child Support Lien' : 'Notice of Lien and Right of Reimbursement';
        const head = type === 'Medicare' ? orgHead(parts[0], parts[1] || 'Benefits Coordination & Recovery Center') : orgHead(parts[0], parts[1] || ({ 'Funding': 'Payoff Department', 'Child Support': 'Child Support Division', 'Workers\' Comp': 'Lien Unit' }[type] || 'Recovery Unit'));
        return `${head}${title(heading, date ? 'Dated ' + date : '')}
            <div class="ld-to">${esc(c.attorney)}<br>${esc(firm().name)}${firm().fax ? '<br>Fax ' + esc(firm().fax) : ''}</div>
            ${kv([[type === 'Child Support' ? 'Obligor' : payoff ? 'Client' : 'Member / patient', c.client.name], ['Date of birth', c.client.dob], ['Date of loss', c.dateOfLoss], ['Our file no.', l && l.file], ['Cause no.', cause], ['Member ID', member], ['Your file', c.caseNumber], ['Reduction request received', reqSent]])}
            ${p(payoff ? `This is the payoff on the funding agreement with your client, <b>${esc(c.client.name)}</b>.` : `This office asserts ${esc(type === 'Child Support' ? 'a child support lien' : 'a lien')} on any recovery by <b>${esc(c.client.name)}</b> for the ${esc(caseWord(c))} of <b>${esc(c.dateOfLoss)}</b>.`)}
            ${n ? p(esc(n)) : ''}
            ${rows.length ? table([payoff ? 'Item' : 'Provider / item', 'Date(s)', 'Amount'], rows, amt != null ? `<tr><td colspan="2"><b>${payoff ? 'Payoff amount' : final ? 'Total due' : 'Amount claimed'}${thru ? ' (good through ' + esc(thru) + ')' : ''}</b></td><td class="n"><b>${money(amt)}</b></td></tr>` : '', ` class="ld-tab ld-lien"${amt != null ? ` data-ld-total="${amt}"` : ''}`) : ''}
            <div class="ld-due">${payoff ? 'Payoff' : final ? 'Final demand' : 'Amount claimed'}: <b>${esc(money(amt))}</b>${thru ? ` · good through <b>${esc(thru)}</b>` : ''}</div>
            ${h('Right of reimbursement')}${p(esc(RIGHTS[type] || RIGHTS['HI Subro']))}
            ${final ? p(esc(sentences(t).filter(x => /due|days/i.test(x)).join(' '))) : ''}
            ${h('Verification')}${p(`To verify this amount or request an updated ${payoff ? 'payoff' : 'lien amount'}, contact ${esc(entity)}${l && l.file ? `, referencing file no. <b>${esc(l.file)}</b>` : ''}, with the ${payoff ? 'client\'s' : 'member\'s'} name and date of birth. Amounts change: request an updated figure before disbursement.`)}
            <div class="ld-sigs">${sig(parts[1] || parts[0], parts[0], false)}</div>`;
    };

    // 🚓 Police / incident report
    B.police = (c, s) => {
        const pol = c.police || {};
        const num = (/\b([A-Z]{2,5}-\d{2}-\d{4,6})\b/.exec(s) || [])[1] || pol.number || '';
        const agency = /animal control/i.test(s) ? 'Animal Control' : (pol.agency || (/^([A-Z][\w ]+? PD)\b/.exec(s) || [])[1] || '');
        const units = [];
        const ps = parties(c);
        if (ps.length) ps.filter(x => x.vehicle).forEach(x => units.push({ cells: [esc((x.vehicle || '').split(' — ')[0]), esc(x.name), esc(x.vehicleYmm || ''), esc(x.plate || ''), esc(x.insurance || ''), esc(x.injuries || '')] }));
        else if (c.pd) {
            const v = c.pd.client, t = c.pd.tp;
            if (v) units.push({ cells: ['Unit 1', esc(v.driver || c.client.name), esc([v.year, v.make, v.model].filter(Boolean).join(' ')), esc(v.plate || ''), '', esc(c.injury && c.injury.primary || '')] });
            if (t) units.push({ cells: ['Unit 2', esc(t.driver || ''), esc([t.year, t.make, t.model].filter(Boolean).join(' ')), esc(t.plate || ''), esc(t.carrierPolicy || t.driverInsurer || ''), ''] });
        }
        return `${orgHead(agency || 'Reporting agency', 'Records Division')}${title(/animal/i.test(s) ? 'Animal Control Incident Report' : 'Traffic Crash / Incident Report', num ? 'Report no. ' + num : '')}
            ${kv([['Report number', num], ['Agency', agency], ['Date of incident', c.dateOfLoss], ['Reporting officer', pol.officer], ['Involved / complainant', `${c.client.name} (DOB ${c.client.dob})`]])}
            ${units.length ? h('Units and persons') + table(['Unit', 'Driver / person', 'Vehicle', 'Plate', 'Insurance', 'Injuries'], units) : ''}
            ${h("Officer's narrative")}${p(esc(pol.narrative || sentences(s).join(' ')))}
            ${h('Findings')}<ul class="ld-ul">${sentences(s).map(x => `<li>${esc(x)}</li>`).join('')}</ul>
            <div class="ld-sigs">${sig(pol.officer || 'Reporting officer', agency, !!pol.officer, '')}</div>`;
    };

    // 🩺 Medical record (or the records index)
    B.record = (c, s) => {
        const many = /every provider|all records/i.test(s);
        const inj = c.injury || {};
        if (many) {
            const rows = (c.facilities || []).map(f => ({ cells: [esc(f.name), esc(f.specialty || ''), esc(f.dates || ''), esc(f.status || '')] }));
            const ch = (c.chrono || []).map(x => ({ cells: [esc((x.dos || []).join(', ')), esc(x.facility), esc(x.notes || '')] }));
            return `${firmHead()}${title('Medical Records Index', 'Records received from the treating providers')}${reLine(c)}
                ${table(['Provider', 'Specialty', 'Dates of treatment', 'Status'], rows)}
                ${ch.length ? h('Treatment summary') + table(['Date(s)', 'Provider', 'Notes'], ch) : ''}
                ${kv([['Primary injury', inj.primary], ['Treatment', inj.details]])}
                ${sentences(s).map(x => p(esc(x))).join('')}`;
        }
        const ch = (c.chrono || []).find(x => s.toLowerCase().includes(String(x.facility || '').split(' ')[0].toLowerCase()));
        const fac = (c.facilities || []).find(f => s.includes(f.name.split(' ')[0]) && f.name.split(' ')[0].length > 3);
        const prov = ch ? ch.facility : fac ? fac.name : (/^(.+?)\s+(?:ER|urgent care|record|visit)/i.exec(s) || [])[1] || 'Treating provider';
        const dos = datesIn(s)[0] || (ch && ch.dos && ch.dos[0]) || '';
        return `${orgHead(prov, 'Health Information Management · Medical Records')}${title('Medical Record', dos ? 'Date of service ' + dos : '')}
            ${kv([['Patient', c.client.name], ['Date of birth', c.client.dob], ['Date of service', dos], ['Date of injury', c.dateOfLoss], ['Mechanism', caseWord(c)]])}
            ${h('Assessment')}${kv([['Diagnosis / injury', inj.primary], ['Body parts', inj.parts], ['Prior history', inj.prior]])}
            ${ch && ch.notes ? h('Clinical notes') + p(esc(ch.notes)) : inj.details ? h('Plan') + p(esc(inj.details)) : ''}
            ${h('Record')}${sentences(s).map(x => p(esc(x))).join('')}
            <div class="ld-sigs">${sig('Attending provider', prov, false)}</div>`;
    };

    // 📝 Intake documents (intake summary or questionnaire, conflict check worksheet)
    B.intake = (c, s) => {
        if (/conflict check/i.test(s)) {
            const names = (/:\s*([^.]+)\./.exec(s) || [])[1] || '';
            const list = names.split(/,\s*(?:and\s+)?|\s+and\s+/).map(x => x.trim()).filter(Boolean);
            return `${firmHead()}${title('Conflict Check Worksheet', datesIn(s)[0] ? 'Run ' + datesIn(s)[0] : '')}${reLine(c)}
                ${table(['Name checked', 'Result'], list.map(n => ({ cells: [esc(n), 'See the Case Notes'] })))}
                ${sentences(s).map(x => p(esc(x))).join('')}`;
        }
        const doi = (/date of incident is (\d{2}\/\d{2}\/\d{4})/.exec(s) || [])[1] || '';
        const emp = c.client.employment || {};
        return `${firmHead()}${title('Client Intake Summary', datesIn(s).filter(d => d !== doi)[0] ? 'Taken ' + datesIn(s).filter(d => d !== doi)[0] : '')}
            ${kv([['Client', c.client.name], ['Date of birth', c.client.dob], ['Phone', c.client.phone], ['Email', c.client.email], ['Address', c.client.address], ['Employer', [emp.employer, emp.title].filter(Boolean).join(' · ')], ['Case type', c.caseType], ['Date of incident (as given at intake)', doi]])}
            ${h('What happened')}${p(esc(String(c.narrative || '').split(/(?<=\.)\s/)[0]))}
            ${kv([['Injury', (c.injury || {}).primary], ['Treatment', (c.injury || {}).details]].concat(ins(c)).concat((c.bi || []).slice(0, 1).map(b => ['At-fault carrier', [b.carrier, b.claim && 'Claim ' + b.claim].filter(Boolean).join(' · ')])))}
            ${(c.facilities || []).length ? h('Providers named') + '<ul class="ld-ul">' + c.facilities.map(f => `<li>${esc(f.name)}${f.dates ? ' (' + esc(f.dates) + ')' : ''}</li>`).join('') + '</ul>' : ''}
            ${h('Intake note')}${sentences(s).map(x => p(esc(x))).join('')}`;
    };

    // ✉ Letters from the firm (LOR, LOP, demand, ante litem, preservation, requests, reduction requests, substitution…)
    B.letter = (c, s) => {
        const t = norm(s), date = datesIn(t)[0] || '';
        const to = (/\b(?:to|with)\s+(?:the\s+)?([A-Z][\w&.,' -]+?)(?:\s+(?:on|for|\(|sent|and Riverton)|[.(:;]|$)/.exec(t) || [])[1] || '';
        const kind = /letter of representation/i.test(t) ? 'Letter of Representation' : /letter of protection/i.test(t) ? 'Letter of Protection'
            : /ante litem/i.test(t) ? 'Ante Litem Notice' : /preservation/i.test(t) ? 'Preservation Letter' : /reduction request/i.test(t) ? 'Lien Reduction Request'
            : /substitution/i.test(t) ? 'Substitution of Counsel' : /demand/i.test(t) ? 'Demand Letter' : /requested|request/i.test(t) ? 'Records and Bills Request' : 'Letter';
        const pol = (c.bi || []).find(b => to && sameName(b.carrier, to)) || (c.pipum || []).find(b => to && sameName(b.carrier, to));
        const claim = (/claim ([A-Z0-9-]{5,})/.exec(t) || [])[1] || (pol && pol.claim) || '';
        return `${firmHead()}${title(kind, date ? 'Dated ' + date : '')}
            ${to ? `<div class="ld-to">${esc(to)}${pol && pol.adjuster ? '<br>Attn: ' + esc(pol.adjuster) : ''}</div>` : ''}
            ${kv([['Re: our client', c.client.name], ['Date of loss', c.dateOfLoss], ['Claim no.', claim], ['Your insured', pol && pol.holder], ['Our file', c.caseNumber]])}
            ${sentences(t).map(x => p(esc(x))).join('')}
            ${kind === 'Letter of Representation' ? p('Please direct all communication about this claim to this office, and do not contact our client directly.') : ''}
            ${kind === 'Letter of Protection' ? p('This office protects the provider\'s reasonable charges for treatment related to the incident, to be paid from any recovery.') : ''}
            <div class="ld-sigs">${sig(c.attorney, firm().name, true, date)}</div>`;
    };

    // 🛡 Letters from an insurer (liability acceptance, policy limits, consent to settle)
    B.carrier = (c, s) => {
        const t = norm(s);
        const from = (/^([A-Z][\w&.' ]+?):/.exec(t) || [])[1] || ((c.bi || [])[0] || {}).carrier || 'Insurer';
        const pol = (c.bi || []).find(b => sameName(b.carrier, from)) || (c.pipum || []).find(b => sameName(b.carrier, from)) || (c.bi || [])[0] || {};
        return `${orgHead(from, 'Claims Department')}${title(/consent/i.test(t) ? 'Consent to Settle' : 'Liability Acceptance and Policy Limits', datesIn(t)[0] ? 'Dated ' + datesIn(t)[0] : '')}
            <div class="ld-to">${esc(c.attorney)}<br>${esc(firm().name)}</div>
            ${kv([['Claimant', c.client.name], ['Our insured', pol.holder], ['Claim no.', pol.claim], ['Policy no.', pol.policy], ['Date of loss', c.dateOfLoss], ['Liability accepted', pol.liability], ['Policy limits', pol.limits], ['Adjuster', pol.adjuster]])}
            ${sentences(t).map(x => p(esc(x))).join('')}
            <div class="ld-sigs">${sig(pol.adjuster || 'Claims adjuster', from, !!pol.adjuster, datesIn(t)[0] || '')}</div>`;
    };

    // ⚖ Court filings
    B.court = (c, s) => {
        const t = norm(s);
        const court = (/in ([A-Z][\w ]+? Court)/.exec(t) || [])[1] || '';
        const def = ((c.counsel || [])[0] || {}).represents || ((c.bi || [])[0] || {}).holder || 'Defendant';
        const lit = c.lit || {};
        return `<header class="ld-lh ld-court"><div class="ld-lh-name">${esc(court ? court.toUpperCase() : 'IN THE TRIAL COURT')}</div></header>
            <div class="ld-caption"><div><b>${esc(String(c.client.name).toUpperCase())}</b>, Plaintiff,<br>v.<br><b>${esc(String(def).toUpperCase())}</b>, Defendant.</div><div>Case of ${esc(c.dateOfLoss)} incident<br>Firm file ${esc(c.caseNumber)}</div></div>
            ${title((sentences(t)[0] || 'Court filing').split(/[(,:.;]/)[0].trim().slice(0, 60) || 'Court filing', 'Filing on file')}
            ${sentences(t).map(x => p(esc(x))).join('')}
            ${kv([['Complaint filed', lit.filed], ['Statute of limitations', lit.sol], ['Discovery cut-off', lit.cutoff], ['Trial', lit.trial]].concat((c.counsel || []).map(o => ['Defense counsel', `${o.name}, ${o.firm}${o.represents ? ' (for ' + o.represents + ')' : ''}${o.phone ? ' · ' + o.phone : ''}`])).concat([['Counsel for Plaintiff', `${c.attorney}, ${firm().name}`]]))}`;
    };

    // 🗂 Forms, authorizations, waivers and anything else
    B.form = (c, s) => {
        const t = norm(s), date = datesIn(t)[0] || '';
        const name = /HIPAA/i.test(t) ? 'Authorization for Release of Health Information (HIPAA)' : /communication authorization/i.test(t) ? 'Communication Authorization'
            : /power of attorney|POA/i.test(t) ? 'Durable Power of Attorney' : /conflict waiver/i.test(t) ? 'Conflict Waiver and Consent to Joint Representation'
            : /letters of administration/i.test(t) ? 'Letters of Administration' : /custody order/i.test(t) ? 'Custody Order (copy)' : /waiver/i.test(t) ? 'Waiver (copy)'
            : /title and registration/i.test(t) ? 'Certificate of Title and Registration (copy)' : /chain-of-custody/i.test(t) ? 'Chain-of-Custody Form' : '';
        if (!name) return B.generic(c, s);
        return `${firmHead()}${title(name, date ? 'Dated ' + date : '')}${reLine(c, [['Address', c.client.address]])}
            ${h('Terms')}${sentences(t).map(x => p(esc(x))).join('')}
            <div class="ld-sigs">${sig(c.client.name, 'Client', !/not (yet )?(signed|returned)/i.test(t), date)}</div>`;
    };
    B.generic = (c, s, ctx) => {
        const t = norm(s), date = datesIn(t)[0] || '';
        const name = (sentences(t)[0] || 'Document').replace(/\s*[(:].*$/, '').replace(/\.$/, '').slice(0, 70);
        return `${firmHead()}${title(name, (ctx && ctx.cat ? ctx.cat : 'File document') + (date ? ' · ' + date : ''))}${reLine(c)}
            ${sentences(t).map(x => p(esc(x))).join('')}`;
    };

    /* ---------- which document(s) a row is ---------- */
    const KINDS = [
        ['piplog', /PIP payment log/i], ['ledger', /medical provider ledger/i], ['costs', /case cost ledger/i],
        ['lien', /lien letter|payoff letter|final demand|reduction letter|reimbursement notice|conditional payment/i],
        ['intake', /intake (?:summary|questionnaire|packet)|conflict check worksheet/i],
        ['release', /\brelease\b/i], ['retainer', /\bretainer\b|fee agreement|contingency[- ]fee/i],
        ['bill', /itemized statement|\bbills?\b|ledgers|specials/i], ['police', /police report|\bPD report|\b[A-Z]{2,4}-\d{2}-\d{5,6}\b|Animal Control report/i],
        ['carrier', /liability acceptance|policy limits letter|consent to settle/i],
        ['record', /\brecords?\b|\bER\b.*record|urgent care visit|CT report/i],
        ['court', /\bcomplaint\b|notice of deposition|scheduling order|order setting|order sending|notice of arbitration|\banswer\b/i],
        ['letter', /letter of (?:representation|protection)|\bdemand\b|ante litem|preservation letter|reduction request|substitution of counsel|requested/i],
        ['form', /HIPAA|authorization|power of attorney|\bPOA\b|conflict waiver|letters of administration|custody order|waiver|title and registration|chain-of-custody/i]
    ];
    const CAT_DEFAULT = { 'Bills': 'bill', 'Invoices': 'lien', 'Police Report': 'police', 'Medical Records': 'record', 'Intake Documents': 'intake', 'Litigation Documents': 'court' };
    function kindOfSentence(x, cat) {
        // the row's category settles a sentence that could be two things (a Bills row's "records" is a bill)
        const hits = KINDS.filter(([, re]) => re.test(x)).map(([k]) => k);
        if (!hits.length) return null;
        if (/\brequested\b/i.test(x) && hits.includes('letter')) return 'letter';   // a request for records or bills is the firm's letter
        if (cat === 'Bills' && hits.includes('bill')) return 'bill';
        if (cat === 'Medical Records' && hits.includes('record') && !hits.includes('letter')) return 'record';
        if (cat === 'Police Report' && hits.includes('police')) return 'police';
        if (hits[0] === 'release' && hits.includes('retainer') && x.search(/retainer/i) < x.search(/release/i)) return 'retainer';
        if (hits[0] === 'police' && hits.includes('letter') && /demand/i.test(x)) return 'letter';   // a claim number that looks like a report number
        return hits[0];
    }
    // The pages of a row: each sentence goes with the document it names (a row can name two: "Retainer (…). Signed release (…).")
    function pages(cat, s) {
        const out = [];
        sentences(s).forEach(x => {
            const k = kindOfSentence(x, cat), last = out[out.length - 1];
            // a sentence that names no document, or the same one again, or the retainer's own authorizations, stays on the page before
            if (last && (!k || last.kind === k || (k === 'form' && last.kind === 'retainer'))) { last.s += ' ' + x; return; }
            out.push({ kind: k || CAT_DEFAULT[cat] || 'generic', s: x });
        });
        if (!out.length) out.push({ kind: CAT_DEFAULT[cat] || 'generic', s: norm(s) });
        // "Intake summary and retainer": the retainer is its own page too
        if (out.length === 1 && out[0].kind === 'intake' && /\bretainer\b/i.test(out[0].s)) out.push({ kind: 'retainer', s: 'Retainer (contingency fee agreement) signed with the intake.' });
        return out;
    }
    const KIND_LABEL = { release: 'Settlement release', retainer: 'Retainer', bill: 'Itemized bill', billing: 'Bills on file', ledger: 'Provider ledger', piplog: 'PIP payment log', costs: 'Case cost ledger',
        lien: 'Lien letter', police: 'Police report', record: 'Medical record', intake: 'Intake', letter: 'Letter', carrier: 'Insurer letter', court: 'Court filing', form: 'Form', generic: 'File document' };

    // A row's document: { kinds, title, html } (html: the pages, each one an .ld-paper)
    function build(c, cat, summary, extra) {
        const s = norm(summary);
        const ctx = Object.assign({ cat, row: rowData(c, s) }, extra || {});
        const ps = pages(cat, s);
        const html = ps.map(pg => {
            let inner;
            try { inner = (B[pg.kind] || B.generic)(c, pg.s, ctx); } catch (e) { inner = B.generic(c, pg.s, ctx); }
            return `<article class="ld-paper" data-kind="${pg.kind}"><div class="ld-mark">TRAINING DOCUMENT: FICTIONAL</div>${inner}
                <footer class="ld-foot">Training document: fictional. Made for LSH CaseWorX practice from the Training Library file ${esc(c.caseNumber || '')} (${esc(c.client.name)}). Not a real record.</footer></article>`;
        }).join('');
        const label = (pg) => pg.kind === 'lien' ? (/payoff/i.test(pg.s) ? 'Payoff letter' : /final demand/i.test(pg.s) ? 'Final demand' : /reduction/i.test(pg.s) ? 'Lien reduction' : 'Lien letter') : (KIND_LABEL[pg.kind] || 'Document');
        return { kinds: ps.map(x => x.kind), title: ps.map(label).join(' + '), html };
    }

    // The file's Doc Hub row with this summary that carries itemized lines, in the file as it is or any start state
    // (a start state's copy of a document is the same document: its lines are on the base row only)
    function rowData(c, s) {
        const k = low(s), file = (c && findCase(c.id)) || c;
        if (!file) return null;
        for (const st of [c].concat(states(file).map(x => x.c))) {
            const d = (st.docs || []).find(x => x && Array.isArray(x.lines) && low(x.summary) === k);
            if (d) return d;
        }
        return null;
    }

    /* ---------- which file a row belongs to ---------- */
    let loadedLibId = null;   // a saved case that is someone's work on a library file (content.trainingLibraryId)
    const libId = () => (window.mockCurrentId && window.mockCurrentId()) || loadedLibId;
    const findCase = (id) => cases().find(c => c.id === id) || null;
    // the file as each program first finds it (training-library.js startFor): the base file, then each start state
    function states(c) {
        const out = [{ state: 'base', c }];
        Object.entries(c.start || {}).forEach(([prog, st]) => out.push({ state: prog, c: Object.assign({}, c, st, { client: Object.assign({}, c.client, st.client || {}) }) }));
        return out;
    }
    let index = null;   // summary text → [{ case, state }]
    function summaryIndex() {
        if (index) return index;
        index = new Map();
        cases().forEach(c => states(c).forEach(st => (st.c.docs || []).forEach(d => {
            const k = low(d.summary); if (!k) return;
            if (!index.has(k)) index.set(k, []);
            index.get(k).push({ c, st, cat: d.cat });
        })));
        return index;
    }
    const wordSet = (s) => new Set(low(s).split(/[^a-z0-9$.,/-]+/).filter(w => w.length > 2));
    function likeFile(c, text) {
        const w = wordSet(text); if (w.size < 3) return false;
        return states(c).some(st => (st.c.docs || []).some(d => { const v = wordSet(d.summary); let n = 0; w.forEach(x => { if (v.has(x)) n++; }); return n / Math.max(w.size, v.size) >= 0.6; }));
    }
    const baseRate = (c) => { const d = (c.docs || []).find(x => /attorney fee (\d+⅓?%)/.test(x.summary || '')); return d ? /attorney fee (\d+⅓?%)/.exec(d.summary)[1] : null; };
    const rowText = (tr) => { const el = tr.querySelector('td:nth-child(2) [contenteditable]'); return el ? norm(el.innerText || el.textContent) : ''; };
    const rowCat = (tr) => { const el = tr.querySelector('td:first-child div'); return el ? norm(el.textContent) : ''; };
    const catName = (t) => { const k = low(t); return ['Bills', 'Case Files', 'Invoices', 'Intake Documents', 'Medical Records', 'Police Report', 'Others', 'Litigation Documents', 'Property Damage'].find(x => x.toLowerCase() === k) || t; };
    // The file and state a row's document is drawn from, or null (not a library row)
    function forRow(tr) {
        if (!tr || tr.querySelector('.doc-attachment a')) return null;   // an uploaded file or a link: that's the document
        const text = rowText(tr); if (!text) return null;
        const hits = summaryIndex().get(low(text)) || [];
        const id = libId(), mc = id && findCase(id);
        const pickState = (c) => {
            const exact = hits.find(x => x.c === c); if (exact) return exact.st;
            // an edited summary: the state whose rows are most like the rows on the page
            const onPage = new Set(Array.from(document.querySelectorAll('#doc-body tr')).map(r => low(rowText(r))));
            return states(c).map(st => ({ st, n: (st.c.docs || []).filter(d => onPage.has(low(d.summary))).length })).sort((a, b) => b.n - a.n)[0].st;
        };
        // on a library file: the file's own summary, or one a trainer edited (most of its words are still the file's)
        if (mc && (hits.some(x => x.c === mc) || likeFile(mc, text))) return { c: mc, st: pickState(mc), cat: catName(rowCat(tr)), text };
        if (mc) return null;
        // a copy of a library file saved without its tag: the summary is the file's own
        const files = Array.from(new Set(hits.map(x => x.c)));
        if (files.length === 1) return { c: files[0], st: pickState(files[0]), cat: catName(rowCat(tr)), text };
        return null;
    }
    function buildRow(tr) {
        const r = forRow(tr); if (!r) return null;
        return Object.assign(build(r.st.c, r.cat, r.text, { baseRate: baseRate(r.c), state: r.st.state }), { file: r.c, state: r.st.state, summary: r.text, cat: r.cat });
    }

    /* ---------- the viewer ---------- */
    const CSS = `
    .ldoc-view{display:inline-flex !important;align-items:center;gap:4px;margin:0 0 6px;padding:6px 10px;border-radius:8px;background:#1E2340;color:#fff;font-size:12px;font-weight:800;letter-spacing:.02em;cursor:pointer;white-space:nowrap;border:2px solid #1E2340;user-select:none}
    .ldoc-view:hover,.ldoc-view:focus-visible{background:#DB8437;border-color:#DB8437;outline:none}
    #ldoc-modal{position:fixed;inset:0;z-index:2147483000;background:rgba(15,18,38,.72);display:flex;align-items:center;justify-content:center;padding:12px}
    #ldoc-modal .ldm-box{background:#eef0f5;border-radius:14px;width:min(980px,100%);height:min(100%,calc(100vh - 24px));display:flex;flex-direction:column;overflow:hidden;box-shadow:0 20px 60px rgba(0,0,0,.45);font-family:Inter,'Segoe UI',Arial,sans-serif}
    #ldoc-modal .ldm-head{display:flex;align-items:center;gap:10px;padding:10px 14px;background:#1E2340;color:#fff;border-bottom:4px solid #DB8437}
    #ldoc-modal .ldm-title{flex:1;min-width:0;font-weight:900;font-size:16px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    #ldoc-modal .ldm-title small{display:block;font-size:12px;font-weight:700;color:#f3c79c}
    #ldoc-modal .ldm-btn{border:0;border-radius:8px;padding:8px 14px;font-weight:900;font-size:14px;cursor:pointer;background:#DB8437;color:#fff}
    #ldoc-modal .ldm-x{background:transparent;color:#fff;font-size:22px;padding:2px 10px}
    html.lsh-no-copy #ldoc-modal [data-ldm="print"]{display:none}
    #ldoc-modal .ldm-entry{padding:8px 16px;background:#fff7ef;border-bottom:1px solid #f1d3b5;color:#1E2340;font-size:14px;font-weight:700}
    #ldoc-modal .ldm-entry b{color:#DB8437;text-transform:uppercase;font-size:12px;letter-spacing:.05em;margin-right:6px}
    #ldoc-modal .ldm-scroll{flex:1;overflow:auto;padding:16px}
    ${''/* the paper: shared with the print window */}`;
    const PAPER_CSS = `
    .ld-paper{position:relative;background:#fff;color:#1E2340;max-width:820px;margin:0 auto 18px;padding:34px 40px 22px;border-radius:4px;box-shadow:0 2px 10px rgba(30,35,64,.18);font-family:Georgia,'Times New Roman',serif;font-size:15.5px;line-height:1.5;font-weight:600;overflow:hidden}
    .ld-paper p{margin:8px 0}
    .ld-mark{position:absolute;top:10px;right:14px;font:900 11px Arial,sans-serif;letter-spacing:.12em;color:#b45309;border:2px solid #DB8437;border-radius:4px;padding:2px 6px}
    .ld-lh{border-bottom:3px solid #1E2340;padding-bottom:8px;margin-bottom:12px}
    .ld-lh-name{font:900 24px Arial,sans-serif;color:#1E2340;letter-spacing:.01em}
    .ld-firm .ld-lh-name{color:#1E2340}.ld-firm{border-bottom-color:#DB8437}
    .ld-lh-sub{font:700 13.5px Arial,sans-serif;color:#475569;margin-top:2px}
    .ld-court{text-align:center}
    .ld-title{font:900 21px Arial,sans-serif;text-transform:uppercase;letter-spacing:.04em;margin:6px 0 0;color:#1E2340}
    .ld-subtitle{font:700 14.5px Arial,sans-serif;color:#DB8437;margin-bottom:10px}
    .ld-h{font:900 15.5px Arial,sans-serif;text-transform:uppercase;letter-spacing:.04em;color:#1E2340;margin:14px 0 4px;border-bottom:1px solid #cbd5e1}
    .ld-kv{border-collapse:collapse;margin:8px 0;width:100%}
    .ld-kv th{text-align:left;width:34%;padding:3px 10px 3px 0;font:800 14px Arial,sans-serif;color:#475569;vertical-align:top}
    .ld-kv td{padding:3px 0;font-weight:700}
    .ld-tab{border-collapse:collapse;width:100%;margin:10px 0;font:700 14.5px Arial,sans-serif}
    .ld-tab th{background:#1E2340;color:#fff;text-align:left;padding:6px 8px;font-weight:900}
    .ld-tab td{border-bottom:1px solid #e2e8f0;padding:6px 8px;vertical-align:top}
    .ld-tab td.n,.ld-tab th:last-child{text-align:right;white-space:nowrap}
    .ld-tab tfoot td{border-top:2px solid #1E2340;background:#fff7ef}
    .ld-tab.ld-lines th:nth-child(4){text-align:right}
    .ld-tab.ld-lines td:first-child,.ld-tab.ld-lines td:nth-child(2){white-space:nowrap}
    .ld-ul{margin:6px 0 6px 20px}
    .ld-to{margin:10px 0;font-weight:800}
    .ld-due{margin:12px 0;padding:10px 14px;border:2px solid #1E2340;border-radius:6px;font:800 16px Arial,sans-serif;display:inline-block}
    .ld-stamp{display:inline-block;margin:10px 0;padding:6px 14px;border:3px solid #15803d;color:#15803d;font:900 16px Arial,sans-serif;letter-spacing:.1em;transform:rotate(-3deg);border-radius:6px}
    .ld-stamp-open{border-color:#b91c1c;color:#b91c1c}
    .ld-sigs{display:flex;flex-wrap:wrap;gap:28px;margin-top:18px}
    .ld-sig{min-width:240px;flex:1}
    .ld-sig-line{border-bottom:2px solid #1E2340;height:34px;display:flex;align-items:flex-end}
    .ld-script{font:italic 400 26px 'Segoe Script','Brush Script MT','Lucida Handwriting',cursive;color:#1e3a8a;line-height:1}
    .ld-sig-who{font:800 14px Arial,sans-serif;margin-top:3px}.ld-sig-who span{display:block;font-weight:700;color:#64748b}
    .ld-sig-date{font:700 14px Arial,sans-serif;margin-top:2px}
    .ld-caption{display:flex;justify-content:space-between;gap:20px;border-bottom:2px solid #1E2340;padding-bottom:10px;margin-bottom:10px;font-weight:700}
    .ld-foot{margin-top:18px;padding-top:8px;border-top:1px dashed #94a3b8;font:700 12.5px Arial,sans-serif;color:#64748b}
    @media print{.ld-paper{box-shadow:none;max-width:none;margin:0;padding:10px 0;page-break-after:always}.ld-paper:last-child{page-break-after:auto}body{background:#fff}}`;
    function style() {
        if ($id('ldoc-style')) return;
        const st = document.createElement('style'); st.id = 'ldoc-style'; st.textContent = CSS + PAPER_CSS; document.head.appendChild(st);
    }
    let lastFocus = null, current = null;
    function close() {
        const m = $id('ldoc-modal'); if (!m) return;
        m.remove(); current = null;
        if (lastFocus && lastFocus.focus) try { lastFocus.focus(); } catch (e) {}
    }
    function show(doc) {
        style(); close();
        current = doc; lastFocus = document.activeElement;
        const m = document.createElement('div');
        m.id = 'ldoc-modal'; m.className = 'no-print'; m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true'); m.setAttribute('aria-label', doc.title);
        m.setAttribute('data-free-edit', '');
        m.innerHTML = `<div class="ldm-box"><div class="ldm-head"><div class="ldm-title">📄 ${esc(doc.title)}<small>${esc(doc.file.client.name)} · ${esc(doc.file.caseNumber || '')} · ${esc(doc.cat)}</small></div>
            <button type="button" class="ldm-btn" data-ldm="print">🖨 Print</button><button type="button" class="ldm-btn ldm-x" data-ldm="close" aria-label="Close">✕</button></div>
            <div class="ldm-entry"><b>Doc Hub entry</b>${esc(doc.summary)}</div>
            <div class="ldm-scroll" tabindex="0">${doc.html}</div></div>`;
        m.addEventListener('click', (e) => {
            const b = e.target.closest('[data-ldm]');
            if (e.target === m || (b && b.dataset.ldm === 'close')) close();
            else if (b && b.dataset.ldm === 'print') print();
        });
        document.body.appendChild(m);
        const x = m.querySelector('[data-ldm="close"]'); if (x) x.focus();
    }
    // Prints the document alone (a frame of its own, so the case's print styles don't apply)
    // (🛡 a course document stays in the course: a signed-in trainee, lsh-no-copy.js on, has no Print; a trainer keeps it)
    function print() {
        if (!current || (window.lshNoCopy && window.lshNoCopy.active)) return;
        const old = $id('ldoc-print'); if (old) old.remove();
        const f = document.createElement('iframe');
        f.id = 'ldoc-print'; f.setAttribute('aria-hidden', 'true'); f.style.cssText = 'position:fixed;width:0;height:0;border:0;left:-9999px;top:0';
        document.body.appendChild(f);
        const d = f.contentDocument;
        d.open();
        d.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(current.title)} · ${esc(current.file.client.name)}</title><style>body{margin:16px;background:#fff}${PAPER_CSS}</style></head><body>${current.html}</body></html>`);
        d.close();
        d.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
        setTimeout(() => {
            try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) {}
            // back to the window (Escape closes it again)
            const x = document.querySelector('#ldoc-modal [data-ldm="close"]'); if (x) x.focus();
        }, 50);
    }
    function open(tr) {
        const doc = buildRow(tr);
        if (!doc) { if (typeof showToast === 'function') showToast('This row has no Training Library document to show.', 'info'); return false; }
        show(doc); return true;
    }
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && $id('ldoc-modal')) { e.preventDefault(); e.stopPropagation(); close(); return; }
        const b = e.target && e.target.closest && e.target.closest('.ldoc-view');
        if (b && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.stopPropagation(); open(b.closest('tr')); }
    }, true);
    // (capture: a view-only case's guards on the case area never see it, and it isn't an edit)
    document.addEventListener('click', (e) => {
        const b = e.target && e.target.closest && e.target.closest('.ldoc-view'); if (!b) return;
        e.preventDefault(); e.stopPropagation(); open(b.closest('tr'));
    }, true);

    /* ---------- the buttons on the rows ---------- */
    const BTN = '<span class="ldoc-view no-print" role="button" tabindex="0" title="Open this document (a Training Library document: fictional)">👁 View document</span>';
    function refresh() {
        const body = $id('doc-body'); if (!body) return;
        style();
        Array.from(body.querySelectorAll(':scope > tr')).forEach(tr => {
            const want = !!forRow(tr), has = tr.querySelector('.ldoc-view');
            if (want && !has) { const cell = tr.children[2]; if (cell) cell.insertAdjacentHTML('afterbegin', BTN); }
            else if (!want && has) has.remove();
        });
    }
    let timer = null;
    const later = () => { clearTimeout(timer); timer = setTimeout(refresh, 60); };
    function start() {
        // the button is never part of the case (savedHtml is what every save, autosave and "changed?" reads)
        const orig = window.savedHtml;
        if (typeof orig === 'function' && !orig.__ldoc) {
            const w = function (el) {
                if (!el || !el.querySelector || !el.querySelector('.ldoc-view')) return orig.apply(this, arguments);
                const copy = el.cloneNode(true);
                copy.querySelectorAll('.ldoc-view').forEach(x => x.remove());
                return orig.call(this, copy);
            };
            w.__ldoc = true; window.savedHtml = w;
        }
        const after = (name, fn) => {
            const f = window[name]; if (typeof f !== 'function' || f.__ldoc) return;
            const w = function () { if (fn) fn.apply(this, arguments); const r = f.apply(this, arguments); later(); return r; };
            w.__ldoc = true; window[name] = w;
        };
        after('applyCaseContentToDOM', (content, root) => { if (!root || root === document) loadedLibId = (content && content.trainingLibraryId) || null; });
        after('blankCaseEditorContent', () => { loadedLibId = null; });
        ['openMockCase', 'closeMockCase'].forEach(n => after(n));
        const body = $id('doc-body');
        if (body) new MutationObserver((list) => {
            // our own button going in or out isn't a change to look at again
            if (list.every(m => m.type === 'childList' && [...m.addedNodes, ...m.removedNodes].every(n => n.nodeType === 1 && n.classList && n.classList.contains('ldoc-view')))) return;
            later();
        }).observe(body, { childList: true, subtree: true, characterData: true });
        refresh();
    }
    window.lshLibraryDocs = { open, close, print, build, forRow, buildRow, refresh, pages, kinds: KIND_LABEL };
    if (document.readyState === 'complete') start(); else window.addEventListener('load', start);
})();
