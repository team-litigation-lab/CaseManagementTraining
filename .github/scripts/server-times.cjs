// Times the server stamped are shown on the reader's own clock.
//
// The server writes its times as SQLite's datetime('now'): UTC with no zone on it ("2026-12-21 07:00:00").
// Read with new Date() they came out as local time, so in Manila (UTC+8) every one was 8 hours early.
// Checks, on a computer set to Manila time:
//   - My Dashboard: an automated review entry's time and the trainer's note's time;
//   - Call Simulator → Results: when each call was saved;
//   - Master Control → Monitoring: a trainee's latest saved case's "Last saved"; a case's previous versions' times;
//   - Master Control → Registrations: the day each was registered;
//   - Master Control → Monitoring → Server Logs: a log line's time.
// And a new Case Note, Task or Finance row is dated MM/DD/YYYY (as the firm writes dates, and as Latest updates reads
// them) on a UK-English browser too, not 21/12/2026.
// Usage: node .github/scripts/server-times.cjs   (from the repository root; needs `npm i playwright`)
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
// 07:00 UTC is 3:00 PM in Manila; read as local it showed 7:00 AM
const CASE = { id: 5, caseId: 'LSH-2026-MVA-000005', clientName: 'Tess Timezone', phase: 'Intake', isDraft: false, ownerUsername: 'ci', submittedBy: 'CI Trainee',
    submittedAt: '2026-12-20 06:00:00', updatedAt: '2026-12-21 07:00:00', createdAt: '2026-12-20 06:00:00', canEdit: true };

(async () => {
    await new Promise(r => server.listen(0, r));
    const base = `http://localhost:${server.address().port}/`;
    const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
    async function open(session, locale) {
        const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, timezoneId: 'Asia/Manila', locale: locale || 'en-US' });
        page.on('pageerror', e => fail(`page error: ${e.message}`));
        page.on('dialog', d => d.accept());
        await page.route('**/api/**', async route => {
            const u = new URL(route.request().url());
            const j = (o) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(o) });
            if (u.pathname === '/api/state') return j({ paused: false, announcement: { text: 'CI' }, alert: { active: false }, ping: null });
            if (u.pathname === '/api/case-repository') return j({ success: true, cases: [CASE] });
            if (u.pathname === '/api/trainee-dashboard') return j({ success: true, username: 'ci', entries: [{
                id: 1, caseRepositoryId: 5, caseId: CASE.caseId, clientName: CASE.clientName, trainingDay: 3,
                findings: [{ check: 'Client Name', status: 'pass', message: 'Client name is on file.' }], changedSections: [],
                aiReview: null, aiReviewStatus: null, createdAt: '2026-12-21 07:00:00',
                trainerComment: 'Good work.', trainerUsername: 'boss', trainerName: 'Tina Trainer', commentUpdatedAt: '2026-12-21 07:30:00' }] });
            if (u.pathname === '/api/monitor-case') return j({ success: true, case: Object.assign({ content: {} }, CASE) });
            if (u.pathname === '/api/case-versions') return j({ success: true, versions: [{ id: 9, caseId: CASE.caseId, clientName: CASE.clientName, phase: 'Intake', isDraft: false, savedBy: 'ci', savedAt: '2026-12-21 05:15:00' }] });
            if (u.pathname === '/api/server-logs') return j({ success: true, logs: [{ id: 1, actorUsername: 'ci', actorBatch: 'B1', action: 'login', label: 'Logged in', details: {}, occurredAt: '2026-12-21 01:45:00' }] });
            if (u.pathname === '/api/drill-results') return j({ success: true, isAdmin: false, results: [{ id: 3, username: 'ci', full_name: 'CI Trainee', batch_id: 'B1', program: 'CM', mode: 'drill',
                calls: 5, score: 80, find_pct: 100, auth_pct: 80, action_pct: 60, avg_seconds: 40, details: '[]', drill_set: 0, created_at: '2026-12-21 07:00:00' }] });
            // registered at 8 PM UTC on 21 December: the 22nd in Manila
            if (u.pathname === '/api/users') return j([{ id: 4, first_name: 'Rea', last_name: 'Gistrant', user_type: 'Trainee', batch_id: 'B122126', username: 'rea', status: 'Pending', created_at: '2026-12-21 20:00:00', training_start_date: '2026-12-22' }]);
            if (u.pathname === '/api/heartbeat') return j([]);
            return j({ success: true });
        });
        await page.addInitScript((s) => sessionStorage.setItem('LSH_SESSION_V1', JSON.stringify(s)), session);
        await page.goto(base, { waitUntil: 'load' });
        await page.waitForTimeout(1200);
        return page;
    }

    // My Dashboard (a trainee)
    const trainee = await open({ username: 'ci', fullName: 'CI Trainee', batchId: 'B1', userType: 'Trainee' });
    await trainee.evaluate(() => openTraineeDashboard());
    await trainee.waitForSelector('#trainee-dash-list .review-entry-time', { timeout: 5000 }).catch(() => fail('My Dashboard showed no review entry'));
    const entryTime = await trainee.textContent('#trainee-dash-list .review-entry-time').catch(() => '');
    if (!/3:00:00\sPM/.test(entryTime)) fail(`My Dashboard's review time isn't 3:00 PM Manila (07:00 UTC): "${entryTime}"`);
    const noteMeta = await trainee.evaluate(() => [...document.querySelectorAll('#trainee-dash-list .review-comment-meta')].map(e => e.textContent).join(' | '));
    if (!/3:30:00\sPM/.test(noteMeta)) fail(`the trainer's note time isn't 3:30 PM Manila (07:30 UTC): "${noteMeta}"`);

    // Call Simulator → Results: when each call was saved
    await trainee.evaluate(() => { closeTraineeDashboard(); openFrontDeskDrill(); fddResults(); });
    await trainee.waitForTimeout(600);
    const drill = await trainee.textContent('#fdd-panel').catch(() => '');
    if (!/2026-12-21 15:00/.test(drill)) fail(`the Call Simulator's results don't list the call at 15:00 Manila (07:00 UTC): "${(drill.match(/2026-12-2\d \d\d:\d\d/) || [drill.replace(/\s+/g, ' ').slice(0, 160)])[0]}"`);

    // Master Control (an Admin): Case Logs, its versions, and Server Logs
    const admin = await open({ username: 'boss', fullName: 'Tina Trainer', batchId: 'B1', userType: 'Admin' });
    await admin.evaluate(() => { openAdminDashboard(); openMonitorCase('ci'); });
    await admin.waitForSelector('#monitor-case-meta .reg-meta', { timeout: 5000 }).catch(() => fail('Monitoring showed no latest saved case'));
    const meta = await admin.textContent('#monitor-case-meta').catch(() => '');
    if (!/Last saved 12\/21\/2026, 3:00:00\sPM/.test(meta)) fail(`Monitoring's "Last saved" isn't 3:00 PM Manila (07:00 UTC): "${meta}"`);
    await admin.evaluate(() => closeMonitorCase());
    await admin.evaluate(() => openCaseVersions(5));
    await admin.waitForTimeout(500);
    const versions = await admin.textContent('#case-versions-modal').catch(() => '');
    if (!/1:15:00\sPM/.test(versions)) fail(`See Previous Versions' time isn't 1:15 PM Manila (05:15 UTC): "${versions.replace(/\s+/g, ' ').slice(0, 200)}"`);
    await admin.evaluate(() => showAdminDashTab('registrations'));
    await admin.waitForSelector('#registrations-list .reg-row', { timeout: 5000 }).catch(() => fail('Registrations listed nobody'));
    const reg = await admin.textContent('#registrations-list .reg-meta').catch(() => '');
    if (!/Registered 12\/22\/2026/.test(reg)) fail(`a registration made at 8 PM UTC on 21 December isn't dated the 22nd in Manila: "${reg}"`);
    await admin.evaluate(() => { closeCaseVersions(); openServerLogs(); });
    await admin.waitForTimeout(500);
    const serverLogs = await admin.textContent('#server-logs-modal').catch(() => '');
    if (!/9:45:00\sAM/.test(serverLogs)) fail(`Server Logs' time isn't 9:45 AM Manila (01:45 UTC): "${serverLogs.replace(/\s+/g, ' ').slice(0, 200)}"`);

    // A new Case Note or Task is dated as the firm writes dates (MM/DD/YYYY), even on a UK-English browser (it was 21/12/2026,
    // which Latest updates reads as month 21: a note from 25 November counted as newer than one from 21 December)
    const uk = await open({ username: 'ci', fullName: 'CI Trainee', batchId: 'B1', userType: 'Trainee' }, 'en-GB');
    const stamped = await uk.evaluate(() => { addRow('note-body'); addRow('task-body'); addRow('fin-body');
        return ['note-body', 'task-body', 'fin-body'].map(id => document.getElementById(id).lastElementChild.querySelector('[contenteditable]').textContent); });
    const want = await uk.evaluate(() => { const d = new Date(); return `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}/${d.getFullYear()}`; });
    if (stamped.some(t => t !== want)) fail(`new Notes, Tasks and Finance rows on a UK-English browser aren't dated ${want} (MM/DD/YYYY): ${JSON.stringify(stamped)}`);
    const repo = await import(require('url').pathToFileURL(path.join(ROOT, 'functions/api/case-repository.js')).href);
    const notes = repo.parseCaseNotes(`<tr><td>11/25/2026</td><td></td><td>older</td></tr><tr><td>${want}</td><td></td><td>newer</td></tr>`);
    if (notes.length !== 2 || !(notes[1].day > notes[0].day)) fail(`Latest updates doesn't read a new note's date as newer: ${JSON.stringify(notes)}`);

    await browser.close(); server.close();
    if (failures.length) { console.error('FAILED:\n - ' + failures.join('\n - ')); process.exit(1); }
    console.log('Server times are shown on the reader\'s clock (My Dashboard, Call Simulator results, Monitoring, versions, Server Logs); new rows are dated MM/DD/YYYY.');
})().catch(e => { console.error(e); process.exit(1); });
