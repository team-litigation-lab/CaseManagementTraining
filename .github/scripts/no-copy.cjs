// 🛡 No copying for trainees (js/lsh-no-copy.js, wired to who is signed in by js/lsh-no-copy-wire.js), in a browser; /api/ calls
// are answered by the test.
// Checks:
// - a signed-in trainee sees a watermark with their name over the page, and it lets clicks through;
// - copy, cut and right-click on the case's text outside a field are refused, and that text can't be selected;
// - the case's fields still work for them: typing and pasting into the Client's Name (an editable box) and the Attorney field
//   (an input), and copying inside a field;
// - dragging the case's text out is refused, while the Medical Chronology's own row drag (draggable rows) still drags;
// - Log Out takes the watermark away;
// - a trainer (Admin), also in 👁 Trainee view, has no watermark and can copy and right-click;
// - a printed page is blank for a trainee, and a Training Library document has no 🖨 Print for them (a trainer has it);
// - the sign-in screen has no watermark.
// Usage: node .github/scripts/no-copy.cjs   (from the repository root; needs playwright)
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
const TRAINEE = { username: 'tina', fullName: 'Tina Trainee', batchId: 'B010126', userType: 'Trainee' };
const ADMIN = { username: 'trainer', fullName: 'CI Trainer', batchId: 'ADMIN', userType: 'Admin' };

// In the page: the watermark's text (from its SVG), and whether a copy / cut / contextmenu event on an element was refused.
const mark = () => {
    const el = document.getElementById('lsh-no-copy-mark');
    if (!el || el.parentNode !== document.body) return null;
    const m = decodeURIComponent(getComputedStyle(el).backgroundImage).match(/<text[^>]*>([^<]*)<\/text>/);
    return { text: m ? m[1] : '', clickThrough: getComputedStyle(el).pointerEvents === 'none' };
};
const refused = ([sel, type]) => {
    const el = document.querySelector(sel); if (!el) return null;
    const e = type === 'contextmenu' ? new MouseEvent(type, { bubbles: true, cancelable: true }) : new ClipboardEvent(type, { bubbles: true, cancelable: true });
    el.dispatchEvent(e); return e.defaultPrevented;
};
const TEXT = 'label[for="client-name-field"]';   // the case's own words, outside any field

// 🗂 a Training Library document (library-docs.js): is its 🖨 Print there to use, and does lshLibraryDocs.print() print it
// (a frame of its own, #ldoc-print, is what it prints)? A course document stays in the course: a trainee has neither.
const libraryPrint = async (page) => {
    await page.waitForFunction(() => window.lshLibraryDocs && window.openMockCase, null, { timeout: 15000 });
    await page.evaluate(() => openMockCase('MC-66', { silent: true }));
    await page.waitForTimeout(900);
    await page.evaluate(() => showTab('docs'));
    await page.locator('#doc-body > tr .ldoc-view').first().click();
    await page.waitForSelector('#ldoc-modal .ld-paper', { timeout: 3000 });
    const out = await page.evaluate(() => { const b = document.querySelector('#ldoc-modal [data-ldm="print"]'); return { button: !!b, shown: !!b && getComputedStyle(b).display !== 'none' }; });
    await page.evaluate(() => { const f = document.getElementById('ldoc-print'); if (f) f.remove(); lshLibraryDocs.print(); });
    await page.waitForTimeout(150);
    out.printed = await page.evaluate(() => !!document.getElementById('ldoc-print'));
    await page.evaluate(() => lshLibraryDocs.close());
    return out;
};

(async () => {
    await new Promise(r => server.listen(Number(process.env.PORT) || 0, r));   // (PORT: a fixed port when several runs share a machine)
    const base = `http://localhost:${server.address().port}/`;
    const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
    const open = async (session, extra) => {
        const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
        await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base.replace(/\/$/, '') });
        const page = await ctx.newPage();
        page.on('pageerror', e => fail(`page error: ${e.message}`));
        page.on('dialog', d => d.accept());
        await page.route(/cdn\.tailwindcss\.com|html2pdf|pages\.dev|workers\.dev/, r => r.fulfill({ contentType: 'text/javascript', body: '' }));
        await page.route('**/api/**', route => {
            const u = new URL(route.request().url());
            const j = (o, status) => route.fulfill({ status: status || 200, contentType: 'application/json', body: JSON.stringify(o) });
            if (u.pathname === '/api/state') return j({ paused: false, locked: false, announcement: null, alert: { active: false }, ping: null });
            if (u.pathname === '/api/case-repository') return j({ success: true, cases: [] });
            if (u.pathname === '/api/session') return session ? j({ success: true, user: session }) : j({ success: false }, 401);
            return j({ success: true });
        });
        if (session) await page.addInitScript(([s, x]) => { if (!sessionStorage.getItem('lsh-no-copy-test')) { sessionStorage.setItem('lsh-no-copy-test', '1'); sessionStorage.setItem('LSH_SESSION_V1', JSON.stringify(s)); if (x) sessionStorage.setItem(x, '1'); } }, [session, extra || '']);
        await page.goto(base + '?program=cm', { waitUntil: 'load' });
        await page.waitForTimeout(1200);
        return page;
    };

    // 1. A trainee
    let page = await open(TRAINEE);
    let m = await page.evaluate(mark);
    if (!m) fail('a signed-in trainee has no watermark');
    else {
        if (!m.text.includes('Tina Trainee')) fail(`the watermark should name the trainee: ${JSON.stringify(m.text)}`);
        if (!m.clickThrough) fail('the watermark should let clicks through');
    }
    if (await page.evaluate(refused, [TEXT, 'copy']) !== true) fail('a trainee could copy the case text');
    if (await page.evaluate(refused, [TEXT, 'cut']) !== true) fail('a trainee could cut the case text');
    if (await page.evaluate(refused, [TEXT, 'contextmenu']) !== true) fail('a trainee could right-click the case text');
    if (await page.evaluate((s) => getComputedStyle(document.querySelector(s)).userSelect, TEXT) !== 'none') fail('a trainee could select the case text');
    // The fields still take typing and pasting
    await page.click('#client-name-field');
    await page.keyboard.type('Maria');
    await page.evaluate(() => navigator.clipboard.writeText(' Santos'));
    await page.keyboard.press('ControlOrMeta+V');
    const name = await page.evaluate(() => document.getElementById('client-name-field').innerText);
    if (!/maria/i.test(name)) fail(`the Client's Name box didn't take typing: ${JSON.stringify(name)}`);
    if (!/santos/i.test(name)) fail(`the Client's Name box didn't take a paste: ${JSON.stringify(name)}`);
    await page.fill('#attorney-field', '');
    await page.click('#attorney-field');
    await page.keyboard.type('Jane Counsel');
    await page.evaluate(() => navigator.clipboard.writeText(', Esq.'));
    await page.keyboard.press('ControlOrMeta+V');
    const att = await page.inputValue('#attorney-field');
    if (!/Jane Counsel/i.test(att) || !/Esq/i.test(att)) fail(`the Attorney field didn't take typing and a paste: ${JSON.stringify(att)}`);
    if (await page.evaluate(refused, ['#attorney-field', 'copy']) !== false) fail('copying inside a field was refused');
    if (await page.evaluate(refused, ['#client-name-field', 'copy']) !== false) fail('copying inside an editable box was refused');
    if (await page.evaluate(refused, ['#attorney-field', 'contextmenu']) !== false) fail('right-click inside a field was refused');
    // clicking in the middle of text already in an editable box puts the cursor there (the click starts on the text, not on the box around it)
    const caretAfterClick = async (page, sel) => {
        await page.evaluate((sel) => { const el = document.querySelector(sel); if (el) { el.blur(); getSelection().removeAllRanges(); el.style.scrollMarginTop = '300px'; el.scrollIntoView({ block: 'start', behavior: 'instant' }); } }, sel);
        await page.waitForTimeout(400);   // (below the page's own top bar, and settled before the place to click is measured)
        const at = await page.evaluate((sel) => {
            const el = document.querySelector(sel); if (!el) return null;
            const n = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode(); if (!n || n.length < 6) return null;
            const r = document.createRange(); r.setStart(n, 4); r.setEnd(n, 5); const b = r.getBoundingClientRect(); return { x: b.left + 1, y: b.top + b.height / 2 };
        }, sel);
        if (!at) return null;
        await page.mouse.click(at.x, at.y);
        return page.evaluate((sel) => { const s = getSelection(), el = document.querySelector(sel); return s.anchorNode && el.contains(s.anchorNode) && s.anchorNode.nodeType === 3 ? s.anchorOffset : -1; }, sel);
    };
    const caret = await caretAfterClick(page, '#client-name-field');
    if (caret !== 4) fail(`clicking inside the Client's Name text doesn't put the cursor there (${caret})`);
    // Dragging the case's text out is refused; the Medical Chronology's own row drag (its ⠿ strip sets draggable) still drags
    if (await page.evaluate((s) => { const e = new DragEvent('dragstart', { bubbles: true, cancelable: true }); document.querySelector(s).dispatchEvent(e); return e.defaultPrevented; }, TEXT) !== true) fail('a trainee could drag the case text out');
    await page.evaluate(() => { addChronology(); addChronology(); showTab('medical'); });
    await page.waitForTimeout(200);
    const handle = await page.evaluate(() => { const r = document.querySelector('#chrono-container > tr'); if (!r) return null; r.scrollIntoView(); const b = r.firstElementChild.getBoundingClientRect(); return b.width ? { x: b.left + 6, y: b.top + b.height / 2 } : null; });
    if (!handle) fail('could not find a Medical Chronology row to drag');
    else {
        await page.mouse.move(handle.x, handle.y); await page.mouse.down();
        const rowDrag = await page.evaluate(() => { const r = document.querySelector('#chrono-container > tr'); const e = new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: new DataTransfer() });
            r.firstElementChild.dispatchEvent(e); const ok = r.draggable && !e.defaultPrevented; r.dispatchEvent(new DragEvent('dragend', { bubbles: true })); return ok; });
        await page.mouse.up();
        if (!rowDrag) fail("the Medical Chronology's row drag was refused for a trainee");
    }
    // A printed page shows none of the case: every part of the page is hidden in print (and a notice says why)
    await page.emulateMedia({ media: 'print' });
    const printed = await page.evaluate((s) => { const top = document.querySelector(s).closest('body > *'); return top ? getComputedStyle(top).display : 'no element'; }, TEXT);
    await page.emulateMedia({ media: 'screen' });
    if (printed !== 'none') fail(`a trainee printing the page gets the case on paper (${printed})`);
    // A Training Library document has no 🖨 Print for a trainee, and printing it from code doesn't print it (no blank page)
    const lib = await libraryPrint(page);
    if (!lib.button) fail('the Training Library document window has no Print button at all (the test lost track of it)');
    if (lib.shown) fail('a trainee sees 🖨 Print on a Training Library document');
    if (lib.printed) fail('lshLibraryDocs.print() prints a Training Library document for a trainee');
    // Log Out
    await page.evaluate(() => logoutSession());
    await page.waitForTimeout(800);
    if (await page.evaluate(mark)) fail('the watermark stayed after Log Out');
    if (await page.evaluate(refused, [TEXT, 'copy']) !== false) fail('copying was still refused after Log Out');
    await page.context().close();

    // 2. A trainer, and a trainer in Trainee view
    for (const [label, extra] of [['a trainer', ''], ['a trainer in Trainee view', 'LSH_TRAINEE_VIEW_V1']]) {
        page = await open(ADMIN, extra);
        if (extra && !(await page.evaluate(() => document.body.classList.contains('trainee-view')))) fail(`${label}: the page isn't in Trainee view`);
        if (await page.evaluate(mark)) fail(`${label} has a watermark`);
        if (await page.evaluate(refused, [TEXT, 'copy']) !== false) fail(`${label} can't copy`);
        if (await page.evaluate(refused, [TEXT, 'contextmenu']) !== false) fail(`${label} can't right-click`);
        const lib = await libraryPrint(page);
        if (!lib.shown || !lib.printed) fail(`${label} can't print a Training Library document (${JSON.stringify(lib)})`);
        await page.context().close();
    }

    // 3. Signed out: the sign-in screen
    page = await open(null);
    if (await page.evaluate(mark)) fail('the sign-in screen has a watermark');
    await page.context().close();

    await browser.close(); server.close();
    if (failures.length) { console.error('No copying for trainees FAILED:\n - ' + failures.join('\n - ')); process.exit(1); }
    console.log('No copying for trainees: the trainee\'s watermark and guards, fields still work, trainers and the sign-in screen unrestricted. All checks passed.');
})().catch(e => { console.error(e); process.exit(1); });
