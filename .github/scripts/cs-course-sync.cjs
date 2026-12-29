// The Closing Specialist files (MC-61 … MC-76) against the Settlement & Liens course they come from: the course's
// js/ln-desk-cases.js (closingspecialisttraining) is the source; mock-cases.js and call-packs.js keep the same client
// (MC-61's renamed, below), case number, settlements, fee, costs, bills and liens. For each case this compares:
//   - what is ON FILE (the CS start state shows out-of-date bills and payoffs on purpose): the Doc Hub's bills
//     ("Balance shown") and lien letters, the itemized lines' totals, the Liens tab (settled and start.cs), the
//     facilities' charges, the PIP log and the medical provider ledger's total, each equal to the course's onFile figures;
//   - the settled file: the gross (target), each settlement release, the retainer's fee, every case cost;
//   - the closing statement (call-packs.js DOCS, the client's script and goal in the Closing Statement Calls): every
//     bill and lien's current balance and final figure (the course's: the payee's floor where it reduces, else the
//     balance; a $0.00 balance is left off), the fee, the costs and the net to the client, worked out as js/ln-desk.js does;
//   - the Lien Negotiator's Reduction Negotiation Call (NEG_FILES and the billing rep): the bill, the balances, the floor,
//     the first offer (10% off, to $5) and the target (halfway to the floor, to $5);
//   - the trainer key (`key`), equal to the course's challenges.
// The course is a private repository, so this isn't in checks.yml (the workflow can't read it): run it by hand after
// changing either side.
// Usage: node .github/scripts/cs-course-sync.cjs <path to the course's js/ln-desk-cases.js>   (from the repository root)
//   e.g.  git -C ../closingspecialisttraining show origin/main:js/ln-desk-cases.js > /tmp/ln-desk-cases.js
//         node .github/scripts/cs-course-sync.cjs /tmp/ln-desk-cases.js
'use strict';
const fs = require('fs'), vm = require('vm'), path = require('path');
const r2 = (n) => Math.round(n * 100) / 100;
function rate(s){ s = String(s); if(/⅓|1\/3/.test(s)) return 1/3; const n = Number(s.replace(/[%\s]/g,'')); return n > 1 ? n/100 : n; }
function load(file){
  const ctx = { window: {} }; vm.createContext(ctx); vm.runInContext(fs.readFileSync(file, 'utf8'), ctx);
  return ctx.window.LN_CASES;
}
const linesOf = (p, corr) => p.lines.concat(!corr && p.onFile && p.onFile.extraLines ? p.onFile.extraLines : []);
function figures(p, corr){
  if(p.lien){ const a = corr || !p.onFile ? p.amount : p.onFile.amount; return { charges: a, pip: 0, health: 0, adj: 0, balance: a }; }
  const o = !corr && p.onFile ? Object.assign({ pip: p.pip, health: p.health, adj: p.adj }, p.onFile) : p;
  const ch = r2(linesOf(p, corr).reduce((s, l) => s + l.amount, 0));
  return { charges: ch, pip: o.pip||0, health: o.health||0, adj: o.adj||0, balance: r2(ch - (o.pip||0) - (o.health||0) - (o.adj||0)) };
}
function calc(c){
  const gross = r2(c.settlements.reduce((s, x) => s + x.amount, 0)), fee = r2(gross * rate(c.fee.pct)), costs = r2(c.costs.reduce((s, x) => s + x.amount, 0));
  const payees = c.payees.map((p) => { const on = figures(p, false), cur = figures(p, true);
    const fin = cur.balance <= 0 ? 0 : (p.reduce && p.reduce.floor != null ? p.reduce.floor : cur.balance);
    return { id: p.id, name: p.name, lien: !!p.lien, type: p.type, onFile: on.balance, onFileCharges: on.charges, current: cur.balance, charges: cur.charges, final: fin, floor: p.reduce ? p.reduce.floor : undefined }; });
  const start = r2(c.payees.reduce((s, p) => s + figures(p, !p.onFile || !!p.onFile.reconcile).balance, 0));
  const tot = r2(payees.reduce((s, p) => s + p.final, 0));
  return { id: c.id, cw: c.caseworx, client: c.client.first + ' ' + c.client.last, caseNo: c.caseNo, gross, settlements: c.settlements.map(s => s.amount), fee, costs, payees, total: tot, net: r2(gross - fee - costs - tot), netBefore: r2(gross - fee - costs - start) };
}
function loadCM(root){
  const ctx = { window: {}, console }; ctx.self = ctx.window; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(root, 'mock-cases.js'), 'utf8') + '\n;this.__M = MOCK_CASES;', ctx);
  vm.runInContext(fs.readFileSync(path.join(root, 'call-packs.js'), 'utf8'), ctx);
  return { cases: ctx.__M, packs: ctx.window.CALL_PACKS };
}
if (!process.argv[2]) { console.error('Usage: node .github/scripts/cs-course-sync.cjs <course js/ln-desk-cases.js>'); process.exit(2); }
const course = load(process.argv[2]);
const root = process.cwd();
const { cases, packs } = loadCM(root);
const NEG = {}; (fs.readFileSync(path.join(root, 'call-packs.js'), 'utf8').match(/^\s*"MC-\d+": "Client:.*$/gm) || []).forEach((l) => { const m = /"(MC-\d+)": (".*")/.exec(l); NEG[m[1]] = JSON.parse(m[2].replace(/,$/, '')); });
const NAMES = { 'MC-61': { 'John Doe': 'Jonah Ashworth', 'Mary Doe': 'Mary Ashworth', 'JOHN DOE': 'JONAH ASHWORTH', 'MARY DOE': 'MARY ASHWORTH' } }; // CaseWorX's own name for the client
const money = (n) => '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num = (s) => Number(String(s).replace(/[$,\s]/g, ''));
const out = []; const bad = (cw, what, cm, want) => out.push(`${cw} · ${what}: CaseWorX ${cm} · course ${want}`);
const eq = (a, b) => Math.abs(a - b) < 0.005;
const rename = (cw, s) => { for (const [a, b] of Object.entries(NAMES[cw] || {})) s = s.split(a).join(b); return s; };
for (const c of course.filter((c) => c.caseworx)) {
  const cw = c.caseworx, m = cases.find((x) => x.id === cw), x = calc(c);
  if (!m) { bad(cw, 'file', 'missing', 'present'); continue; }
  const name = rename(cw, c.client.first + ' ' + c.client.last);
  if (m.client.name !== name) bad(cw, 'client', m.client.name, name);
  if (m.caseNumber !== c.caseNo) bad(cw, 'case number', m.caseNumber, c.caseNo);
  if (!eq(num(m.target), x.gross)) bad(cw, 'gross (target)', m.target, money(x.gross));
  const allDocs = m.docs.concat(m.start.cs.docs);
  c.settlements.forEach((s) => { const d = m.docs.find((d) => d.summary.startsWith(`Settlement release (${s.type})`));
    const got = d && /: \$ ([\d,.]+), dated/.exec(d.summary); if (!got || !eq(num(got[1]), s.amount)) bad(cw, `settlement ${s.type}`, got ? got[1] : 'none', money(s.amount)); });
  const ret = m.docs.find((d) => /^Retainer agreement: attorney fee/.test(d.summary));
  if (!ret || !ret.summary.includes(c.fee.pct)) bad(cw, 'fee', ret ? ret.summary.slice(0, 40) : 'none', c.fee.pct);
  const fin = (m.finance || []).reduce((s, f) => s + num(f.amount), 0);
  if (!eq(fin, x.costs)) bad(cw, 'costs (finance tab)', money(fin), money(x.costs));
  c.costs.forEach((k) => { const f = (m.finance || []).find((f) => f.desc === k.label); if (!f || !eq(num(f.amount), k.amount)) bad(cw, `cost ${k.label}`, f ? f.amount : 'none', money(k.amount)); });
  // what is ON FILE (the CS start state shows the out-of-date bills on purpose: these must equal the course's onFile figures)
  x.payees.forEach((p) => {
    const docs = allDocs.filter((d) => d.summary.startsWith(p.name + ':'));
    if (!docs.length) bad(cw, `${p.name} doc`, 'none', 'present');
    docs.forEach((d) => { const g = p.lien ? /: \$ ([\d,]+\.\d\d)\.$/.exec(d.summary) : /Balance shown: \$ ([\d,]+\.\d\d)/.exec(d.summary);
      if (!g || !eq(num(g[1]), p.onFile)) bad(cw, `${p.name} on file (Doc Hub)`, g ? '$' + g[1] : 'none', money(p.onFile));
      if (d.lines) { const t = r2(d.lines.reduce((s, l) => s + (l.charge != null ? l.charge : l.paid != null ? l.paid : l.amount || 0), 0)); if (!eq(t, p.lien ? p.onFile : p.onFileCharges)) bad(cw, `${p.name} itemized lines total`, money(t), money(p.lien ? p.onFile : p.onFileCharges)); } });
    if (p.lien) [['liens', m.liens], ['start.cs liens', m.start.cs.liens]].forEach(([w, ls]) => { const l = ls.find((l) => l.entity === p.name);
      if (!l || !eq(num(l.amount), p.onFile)) bad(cw, `${p.name} ${w}`, l ? l.amount : 'none', money(p.onFile)); });
    else { const f = m.facilities.find((f) => f.name === p.name); if (!f || !eq(num(f.charges), p.onFileCharges)) bad(cw, `${p.name} facility charges`, f ? f.charges : 'none', money(p.onFileCharges)); }
  });
  if (c.pip) { const tot = r2(c.pip.payments.reduce((s, y) => s + y.amount, 0)), w = `${c.pip.payments.length} payments, $ ${tot.toLocaleString('en-US', { minimumFractionDigits: 2 })} of the $ ${c.pip.limit.toLocaleString('en-US', { minimumFractionDigits: 2 })} limit`;
    allDocs.filter((d) => d.summary.startsWith('PIP payment log')).forEach((d) => { if (!d.summary.includes(w)) bad(cw, 'PIP log', d.summary, w); });
    if (!allDocs.some((d) => d.summary.startsWith('PIP payment log'))) bad(cw, 'PIP log', 'none', w); }
  const led = m.start.cs.docs.find((d) => d.summary.startsWith('Medical provider ledger'));
  const ledWant = r2(x.payees.filter((p) => !p.lien).reduce((s, p) => s + p.onFile, 0));
  const lg = led && /Total on file \$ ([\d,]+\.\d\d)/.exec(led.summary); if (!lg || !eq(num(lg[1]), ledWant)) bad(cw, 'provider ledger total on file', lg ? lg[1] : 'none', money(ledWant));
  // the settled file's closing statement (call-packs.js), the client's script and the trainer key: the FINAL figures
  const doc = packs.DOCS[cw], call = packs.CALLS.find((k) => k.doc === cw && k.line === 'Closing Statement Calls');
  [['DOCS', doc && doc.text], ['call script', call && call.hidden]].forEach(([w, t]) => {
    if (!t) return bad(cw, w, 'missing', 'present');
    const ng = /TOTAL NET SETTLEMENT TO THE CLIENT: \$([\d,.]+)/.exec(t); if (!ng || !eq(num(ng[1]), x.net)) bad(cw, `${w} net`, ng ? '$' + ng[1] : 'none', money(x.net));
    const gg = /TOTAL GROSS SETTLEMENT: \$([\d,.]+)/.exec(t); if (!gg || !eq(num(gg[1]), x.gross)) bad(cw, `${w} gross`, gg ? gg[1] : 'none', money(x.gross));
    const fg = /Attorney fee \([^)]*\)[^:]*: \$([\d,.]+)/.exec(t); if (!fg || !eq(num(fg[1]), x.fee)) bad(cw, `${w} fee`, fg ? fg[1] : 'none', money(x.fee));
    const cg = /Costs and expenses advanced by the firm: .*= \$([\d,.]+)/.exec(t); if (!cg || !eq(num(cg[1]), x.costs)) bad(cw, `${w} costs`, cg ? cg[1] : 'none', money(x.costs));
    x.payees.forEach((p) => { const esc = p.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(`· ${esc} \\([^\\n]*?\\): (?:reduced from \\$([\\d,.]+) to )?\\$([\\d,.]+)`); const g = re.exec(t);
      if (!g) { if (p.final > 0 || (p.current > 0)) bad(cw, `${w} ${p.name}`, 'not on the statement', `${money(p.current)} → ${money(p.final)}`); return; }
      if (!eq(num(g[2]), p.final)) bad(cw, `${w} ${p.name} final`, '$' + g[2], money(p.final));
      if (g[1] && !eq(num(g[1]), p.current)) bad(cw, `${w} ${p.name} balance`, '$' + g[1], money(p.current)); });
  });
  if (call) { const ng = call.goals.map((g) => /net to the client exactly: \$([\d,.]+)/.exec(g)).find(Boolean); if (!ng || !eq(num(ng[1]), x.net)) bad(cw, 'call goal net', ng ? ng[1] : 'none', money(x.net)); }
  // 🤝 Lien Negotiator: the Reduction Negotiation Call's bill (NEG_FILES) and the billing rep's script (MC-61 … MC-72)
  const neg = packs.CALLS.find((k) => k.doc === cw && k.line === 'Reduction Negotiation Calls');
  if (neg) {
    const p = x.payees.find((p) => neg.role.endsWith(', ' + p.name)), cp = c.payees.find((q) => q.name === p.name), r5 = (n) => Math.round(n / 5) * 5;
    const medBal = r2(x.payees.filter((q) => !q.lien).reduce((s, q) => s + q.current, 0)), liens = r2(x.payees.filter((q) => q.lien).reduce((s, q) => s + q.current, 0));
    const nf = (NEG[cw] || '');
    const a = /All medical balances on the file: \$([\d,]+\.\d\d) · liens: \$([\d,]+\.\d\d)/.exec(nf);
    if (!a || !eq(num(a[1]), medBal)) bad(cw, 'NEG_FILES medical balances', a ? a[1] : 'none', money(medBal));
    if (!a || !eq(num(a[2]), liens)) bad(cw, 'NEG_FILES liens', a ? a[2] : 'none', money(liens));
    const parts = [`total charges ${money(p.charges)}`].concat(cp.pip ? [`PIP paid ${money(cp.pip)}`] : [], cp.health ? [`health insurance paid ${money(cp.health)}`] : [], cp.adj ? [`adjustments ${money(cp.adj)}`] : [], [`balance ${money(p.current)}`]).join(' · ');
    if (!nf.includes(parts)) bad(cw, 'NEG_FILES bill', (/total charges[^\n]*/.exec(nf) || ['none'])[0], parts);
    const t = neg.facts + '\n' + neg.goals.join('\n') + '\n' + neg.hidden;
    const want = { [`balance is`]: money(p.current), 'as low as': money(p.floor), '10% off (': money(r5(p.current * 0.9)), 'at or below': money(r5((p.current + p.floor) / 2)), 'Never go below': money(p.floor), 'confirms the balance (': money(p.current), [`${p.name}'s balance is`]: money(p.current) };
    for (const [k, v] of Object.entries(want)) { const i = t.indexOf(k); const g = i < 0 ? null : /\$[\d,]+\.\d\d/.exec(t.slice(i)); if (!g || g[0] !== v) bad(cw, `LN call "${k}"`, g ? g[0] : 'none', v); }
    const hp = /The balance is \$[\d,.]+ \(([^)]*)\)/.exec(neg.hidden), hw = parts.replace(/ · balance.*/, '').replace('total charges', 'charges').split(' · ').join(', ');
    if (!hp || hp[1] !== hw) bad(cw, 'LN call charges', hp ? hp[1] : 'none', hw);
  }
  const key = (c.challenges || []).map((s) => rename(cw, s));
  if (JSON.stringify(key) !== JSON.stringify(m.key || [])) (m.key || []).forEach((k, i) => { if (k !== key[i]) bad(cw, `trainer key [${i}]`, JSON.stringify(k), JSON.stringify(key[i])); });
  if ((m.key || []).length < key.length) key.slice((m.key || []).length).forEach((k, i) => bad(cw, `trainer key [${(m.key || []).length + i}]`, 'missing', JSON.stringify(k)));
}
console.log(out.length ? out.join('\n') + `\n${out.length} mismatch${out.length === 1 ? '' : 'es'} with the course.` : 'MC-61 … MC-76 match the course (' + course.filter((c) => c.caseworx).length + ' cases).');
process.exit(out.length ? 1 : 0);
