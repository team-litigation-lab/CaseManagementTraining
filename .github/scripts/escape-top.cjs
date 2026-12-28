// Escape closes only the window in front, and Ctrl+K's search opens in front (top-layer.js, case-library.js,
// training-library.js, front-desk-drill.js), in a browser; /api/ calls are answered by the test.
// Checks:
// - with the Case Library open and New Intake (#nm-modal) in front of it, Escape doesn't close the Case Library;
// - Ctrl+K with New Intake open shows the Case Library's search in front of New Intake (not the header's drop-down
//   behind it), and closing the Case Library puts it back at its own level;
// - with the Case Library open and the read-only case view (#case-logs-view-modal) in front, Escape closes the view
//   only, then a second Escape closes the Case Library;
// - Escape closes the Call Simulator panel (#fdd-panel) when it is in front, and the Training Library's window;
// - with no window open, Escape closes nothing it shouldn't (the case stays as it is).
// (The read-only view opened from 👥 Trainee Cases going back to the trainee list is in trainee-cases.cjs.)
// Usage: node .github/scripts/escape-top.cjs   (from the repository root; needs playwright)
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
    const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
    page.on('pageerror', e => fail(`page error: ${e.message}`));
    page.on('dialog', d => d.accept());
    await page.route(/cdn\.tailwindcss\.com|html2pdf/, r => r.fulfill({ contentType: 'text/javascript', body: '' }));
    await page.route('**/api/**', route => {
        const u = new URL(route.request().url());
        const j = (o) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(o) });
        if (u.pathname === '/api/state') return j({ paused: false, locked: false, announcement: null, alert: { active: false }, ping: null });
        if (u.pathname === '/api/case-repository') return j({ success: true, cases: [] });
        return j({ success: true });
    });
    await page.addInitScript(s => sessionStorage.setItem('LSH_SESSION_V1', JSON.stringify(s)), { username: 'trainer', fullName: 'CI Trainer', batchId: 'ADMIN', userType: 'Admin' });
    await page.goto(base + '?program=cm', { waitUntil: 'load' });
    await page.waitForTimeout(1200);
    const isOpen = (sel) => page.evaluate((s) => { const el = document.querySelector(s); return !!el && (el.classList.contains('open') || el.matches('.open')); }, sel);
    const esc = async () => { await page.keyboard.press('Escape'); await page.waitForTimeout(150); };
    const clear = () => page.evaluate(() => { document.activeElement && document.activeElement.blur && document.activeElement.blur(); });

    if (await page.evaluate(() => typeof lshTopLayer !== 'function' || typeof lshEscapeTop !== 'function')) fail('top-layer.js is not loaded (lshTopLayer / lshEscapeTop)');

    // 1. New Intake in front of the Case Library: Escape leaves the Case Library open
    await page.evaluate(() => { openCaseLibrary('search'); openNewMatter(); });
    await page.waitForTimeout(250);
    if (!(await isOpen('#case-library-modal')) || !(await isOpen('#nm-modal'))) fail('could not open the Case Library and New Intake');
    if (await page.evaluate(() => (lshTopLayer() || {}).id) !== 'nm-modal') fail(`New Intake should be the window in front: ${await page.evaluate(() => (lshTopLayer() || {}).id)}`);
    await clear(); await esc();
    if (!(await isOpen('#case-library-modal'))) fail('Escape with New Intake in front closed the Case Library behind it');

    // 2. Ctrl+K with New Intake open: the Case Library's search, in front of New Intake
    await page.evaluate(() => closeCaseLibrary());
    await page.keyboard.press('Control+k'); await page.waitForTimeout(250);
    const k = await page.evaluate(() => {
        const m = document.getElementById('case-library-modal'), nm = document.getElementById('nm-modal');
        const z = (el) => parseInt(getComputedStyle(el).zIndex, 10);
        const bar = document.getElementById('cl-bar-results');
        return { lib: m && m.classList.contains('open'), above: !!m && z(m) > z(nm), top: (lshTopLayer() || {}).id, barBehind: !!bar && bar.classList.contains('open') && !m.classList.contains('open'), focus: document.activeElement && document.activeElement.id };
    });
    if (!k.lib || !k.above || k.top !== 'case-library-modal' || k.barBehind) fail(`Ctrl+K with New Intake open should show the Case Library's search in front of it: ${JSON.stringify(k)}`);
    if (k.focus !== 'cl-search') fail(`Ctrl+K over New Intake should put the cursor in the Case Library's search (focus: ${k.focus})`);
    await esc();
    const after = await page.evaluate(() => ({ lib: document.getElementById('case-library-modal').classList.contains('open'), nm: document.getElementById('nm-modal').classList.contains('open'), z: document.getElementById('case-library-modal').style.zIndex }));
    if (after.lib || !after.nm || after.z !== '2990') fail(`Escape over New Intake should close the Case Library only, back at its own level: ${JSON.stringify(after)}`);
    await page.evaluate(() => { const b = document.querySelector('#nm-modal [data-nm="close"]'); if (b) b.click(); });
    await page.waitForTimeout(200);
    if (await isOpen('#nm-modal')) await page.evaluate(() => document.getElementById('nm-modal').classList.remove('open'));

    // 3. the read-only case view in front of the Case Library: Escape closes the view, then the Case Library
    await page.evaluate(() => { openCaseLibrary('search'); const v = document.getElementById('case-logs-view-modal'); v.classList.add('tc-front'); v.classList.add('open'); });
    await page.waitForTimeout(150);
    await clear(); await esc();
    let st = await page.evaluate(() => ({ view: document.getElementById('case-logs-view-modal').classList.contains('open'), lib: document.getElementById('case-library-modal').classList.contains('open') }));
    if (st.view || !st.lib) fail(`Escape with the read-only view in front of the Case Library should close the view only: ${JSON.stringify(st)}`);
    await clear(); await esc();
    if (await isOpen('#case-library-modal')) fail('a second Escape did not close the Case Library');

    // 4. the Call Simulator panel and the Training Library's window
    await page.evaluate(() => openFrontDeskDrill()); await page.waitForTimeout(400);
    if (!(await isOpen('#fdd-panel'))) fail('could not open the Call Simulator');
    await clear(); await esc(); await page.waitForTimeout(300);
    if (await isOpen('#fdd-panel')) fail('Escape did not close the Call Simulator panel');
    await page.evaluate(() => typeof openTrainingLibrary === 'function' && openTrainingLibrary()); await page.waitForTimeout(300);
    if (await isOpen('#library-modal')) {
        await clear(); await esc();
        if (await isOpen('#library-modal')) fail('Escape did not close the Training Library window');
    }

    // 5. nothing open: Escape changes nothing
    const before = await page.evaluate(() => document.getElementById('client-name-field') && document.getElementById('client-name-field').innerText);
    await clear(); await esc();
    if (await page.evaluate(() => document.getElementById('client-name-field') && document.getElementById('client-name-field').innerText) !== before) fail('Escape with nothing open changed the case');

    await browser.close(); server.close();
    if (failures.length) { console.log(`${failures.length} failure(s):`); failures.forEach((f, i) => console.log(`${i + 1}. ${f}`)); process.exit(1); }
    console.log('Escape closes only the window in front; Ctrl+K opens in front.');
})().catch(e => { console.error(e); process.exit(1); });
