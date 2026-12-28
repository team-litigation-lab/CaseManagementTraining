// The case status line fits its card (phase-fit.js), in a browser at 1366×768 and 1920×1080; /api/ calls are answered
// by the test. For every case status in the picker (the longest, "UM OR UIM SETTLEMENT NEGOTIATIONS", among them):
// - the big status line (#display-phase) is whole inside the case card: nothing past its right edge, nothing cut off;
// - it is never shown below 12 px;
// - a short status ("INTAKE") keeps the stylesheet's size (it isn't made small for nothing).
// Usage: node .github/scripts/phase-fit.cjs   (from the repository root; needs playwright)
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = process.cwd();
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };
const server = http.createServer((req, res) => {
    let f = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname)); if (f.endsWith('/')) f += 'index.html';
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); res.end(fs.readFileSync(f));
});
const failures = []; const fail = (m) => failures.push(m);

(async () => {
    await new Promise(r => server.listen(0, r));
    const base = `http://localhost:${server.address().port}/`;
    const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
    for (const [width, height] of [[1366, 768], [1920, 1080]]) {
        const page = await browser.newPage({ viewport: { width, height } });
        page.on('pageerror', e => fail(`${width}: page error: ${e.message}`));
        page.on('dialog', d => d.accept());
        await page.route(/html2pdf/, r => r.fulfill({ contentType: 'text/javascript', body: '' }));
        await page.route('**/api/**', route => {
            const u = new URL(route.request().url());
            const j = (o) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(o) });
            if (u.pathname === '/api/state') return j({ paused: false, locked: false, announcement: null, alert: { active: false }, ping: null });
            if (u.pathname === '/api/case-repository') return j({ success: true, cases: [] });
            return j({ success: true });
        });
        await page.addInitScript(s => sessionStorage.setItem('LSH_SESSION_V1', JSON.stringify(s)), { username: 'trainee', fullName: 'CI Trainee', batchId: 'B1', userType: 'Trainee' });
        await page.goto(base + '?program=cm', { waitUntil: 'load' });
        await page.waitForTimeout(1500);
        if (await page.evaluate(() => typeof lshFitPhase !== 'function')) { fail('phase-fit.js is not loaded (lshFitPhase)'); await page.close(); continue; }
        const values = await page.evaluate(() => Array.from(document.querySelectorAll('#phase-selector option')).map(o => o.value));
        if (values.length < 10) fail(`${width}: the status picker has only ${values.length} statuses`);
        let base30 = null;
        for (const v of values) {
            const r = await page.evaluate(async (v) => {
                const sel = document.getElementById('phase-selector'); sel.value = v;
                if (typeof updatePhaseDisplay === 'function') updatePhaseDisplay(v); else sel.dispatchEvent(new Event('change'));
                await new Promise(res => requestAnimationFrame(() => requestAnimationFrame(res)));
                const el = document.getElementById('display-phase'), row = el.parentElement;
                const card = row.getBoundingClientRect(), box = el.getBoundingClientRect();
                return { text: el.textContent.trim(), size: parseFloat(getComputedStyle(el).fontSize), cut: el.scrollWidth - el.clientWidth, past: Math.round(box.right - card.right), w: el.clientWidth };
            }, v);
            if (r.cut > 1) fail(`${width}: "${r.text}" is cut off by ${r.cut}px at ${r.size}px`);
            if (r.past > 1) fail(`${width}: "${r.text}" runs ${r.past}px past the case card`);
            if (r.size < 12) fail(`${width}: "${r.text}" is shown at ${r.size}px, under 12px`);
            if (v === 'Intake') base30 = r.size;
        }
        const plain = await page.evaluate(() => { const el = document.getElementById('display-phase'); el.style.removeProperty('font-size'); return parseFloat(getComputedStyle(el).fontSize); });
        if (base30 != null && base30 < plain) fail(`${width}: "INTAKE" was made smaller (${base30}px) than the stylesheet's ${plain}px`);
        await page.close();
    }
    await browser.close(); server.close();
    if (failures.length) { console.log(`\n${failures.length} failure(s):`); failures.forEach((m, i) => console.log(`${i + 1}. ${m}`)); process.exit(1); }
    console.log('Case status fit passed: every status is whole inside the case card at 1366×768 and 1920×1080, never under 12px, a short one at full size.');
})().catch(e => { console.error(e); failures.forEach((m, i) => console.log(`${i + 1}. ${m}`)); process.exit(1); });
