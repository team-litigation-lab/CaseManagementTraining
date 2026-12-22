// Not a routed endpoint (the leading _ keeps Pages from mapping a URL to it).
//
// The debrief of a Call Simulator line's call (call-packs.js), graded on the server so its score can't be made up.
// A graded call counts in the trainee's course (the Portal's /api/call-results), and its score used to be the number
// the browser sent: anyone could post { mode: 'graded', score: 100 } to /api/drill-results.
//
// Now:
//   1. /api/call-ai with { purpose: 'review', grade: { call, transcript, secs, spoken, note, picked, graded } } builds the
//      grading request here, from the call in call-packs.js (its goals, scorecard, rubric and file) and the shared
//      GRADE_SYSTEM: the browser's own system prompt and messages are ignored. The model's answer is read here with
//      parseGrade (the same code the page uses), and the grade is kept in call_grades; the answer carries its gradeId.
//   2. /api/drill-results takes a graded call only with a gradeId of the trainee's own, for that call, from the last day,
//      not saved before: its score, verdict, scorecard, goals, the file they matched, and the call's program, line, title
//      and course all come from the kept grade and the call, not from the browser. Each grade is saved once.
// What the server can't see is the call itself (live voice runs between the browser and Google), so the transcript is
// still the browser's; but the grading instructions, the rubric and the number are the server's.
import packs from '../call-packs.js';

const DDL = `CREATE TABLE IF NOT EXISTS call_grades (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL,
    call_id TEXT NOT NULL,
    graded INTEGER NOT NULL DEFAULT 0,
    grade TEXT NOT NULL,
    drill_id INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
)`;
export const ensureGradeTable = (db) => db.prepare(DDL).run();

const text = (v, n) => String(v == null ? '' : v).slice(0, n);

// The grading request for { call, transcript, secs, spoken, note, picked }, or null for a call that isn't a line's call.
// (The same limits as the page: the last 14,000 characters of the transcript, a 3,000-character note.)
export function gradeRequest(g) {
    const c = packs.find(String((g && g.call) || ''));
    if (!c) return null;
    let transcript = text(g.transcript, 200000);
    if (transcript.length > 14000) transcript = '…' + transcript.slice(-14000);
    const secs = Math.max(0, Math.min(3600, parseInt(g.secs, 10) || 0));
    const note = text(g.note, 3000);
    const picked = c.doc ? { id: text(g.picked, 60) || null } : null;
    const prompt = packs.gradePrompt(c, { transcript, secs, spoken: !!g.spoken, note: note.trim().length >= 30 ? note : '', picked });
    return { call: c, secs, picked, graded: !!g.graded, system: packs.GRADE_SYSTEM, messages: [{ role: 'user', text: prompt }], module: packs.aiModule(c) };
}

// Keeps the grade read from the model's answer; its id, or null when the answer can't be read as a grade.
export async function keepGrade(db, username, req, answer) {
    const g = packs.parseGrade(answer, req.call);
    if (!g) return null;
    await ensureGradeTable(db);
    const row = await db.prepare(`INSERT INTO call_grades (username, call_id, graded, grade) VALUES (?, ?, ?, ?) RETURNING id`)
        .bind(username, req.call.id, req.graded ? 1 : 0, JSON.stringify(Object.assign({ picked: req.picked ? req.picked.id : null, secs: req.secs }, g))).first();
    if (Math.random() < 0.02) await db.prepare(`DELETE FROM call_grades WHERE created_at < datetime('now', '-7 days')`).run();
    return row ? row.id : null;
}

// A graded line call about to be saved (body: /api/drill-results' POST): its score and details from the kept grade.
// → { error, status } | { repeat: true } (that grade was saved already) | { claim } (the grade's id: call savedAs(claim, id) once the row is in)
export async function applyGrade(db, session, body, d) {
    const id = parseInt(body.gradeId, 10);
    if (!id) return { error: 'This call\'s debrief didn\'t come from the server. Get the debrief again to save the call.', status: 400 };
    const c = packs.find(String(d.id || ''));
    if (!c) return { error: 'Unknown call.', status: 400 };
    await ensureGradeTable(db);
    const row = await db.prepare(`SELECT * FROM call_grades WHERE id = ? AND username = ? AND call_id = ? AND created_at > datetime('now', '-1 day')`)
        .bind(id, session.username, c.id).first();
    if (!row) return { error: 'This call\'s debrief wasn\'t found (it may be over a day old). Get the debrief again to save the call.', status: 400 };
    // One saved call per grade: the first save claims it (two at once: one wins), a repeat is answered as saved.
    const claimed = await db.prepare(`UPDATE call_grades SET drill_id = 0 WHERE id = ? AND drill_id IS NULL RETURNING id`).bind(id).first();
    if (!claimed) return { repeat: true };
    let g = {}; try { g = JSON.parse(row.grade) || {}; } catch (e) { g = {}; }
    const file = c.doc ? { id: c.doc, picked: g.picked || null, ok: g.picked === c.doc } : null;
    Object.assign(d, {
        pack: true, id: c.id, program: c.program, line: c.line, title: c.title, caller: c.name, role: c.role,
        score: g.score, verdict: g.verdict, goals: g.goals, strengths: g.strengths, improve: g.improve, betterLine: g.betterLine,
        scorecard: g.scorecard || null, file, course: packs.courseOf(c), gradeId: id
    });
    delete d.docket;
    Object.assign(body, { program: c.program, calls: 1, score: g.score, findPct: file && file.ok ? 100 : 0, authPct: 0, actionPct: 0 });
    return { claim: id };
}
export const savedAs = (db, claim, drillId) => db.prepare(`UPDATE call_grades SET drill_id = ? WHERE id = ?`).bind(drillId, claim).run();

// The Firm Calendar's 📋 Docketing check (docket-grader.js) grades the trainee's calendar in the browser, so the server
// can't redo it. It can hold it to its own shape: it's always the FT Calendar Management lesson-5 docketing result
// (it can't stand in for another call), its score is the weighted average of its rows (each a whole 0-5) as a %, never
// a number sent beside them.
export function checkDocket(body, d) {
    const card = d.scorecard && typeof d.scorecard === 'object' ? d.scorecard : null;
    const rows = card && Array.isArray(card.rows) ? card.rows : [];
    if (!rows.length || rows.length > 40) return { error: 'The docketing check has no deadlines to grade.', status: 400 };
    const clean = [];
    for (const r of rows) {
        const s = Number(r && r.score), w = Number(r && r.weight);
        if (!Number.isInteger(s) || s < 0 || s > 5 || !(w > 0 && w <= 10)) return { error: 'The docketing check\'s grades are out of range.', status: 400 };
        clean.push({ metric: text(r.metric, 120), weight: w, score: s, feedback: text(r.feedback, 400) });
    }
    const avg = clean.reduce((a, r) => a + r.weight * r.score, 0) / clean.reduce((a, r) => a + r.weight, 0);
    const pct = Math.max(0, Math.min(100, Math.round(avg / 5 * 100)));
    Object.assign(d, {
        pack: true, docket: true, id: 'docket_' + String(d.id || '').replace(/^docket_/, '').replace(/[^A-Za-z0-9-]/g, '').slice(0, 40),
        program: 'FT', line: 'Calendar Management Mock Calls', title: ('Docketing check · ' + text(d.title, 200).replace(/^Docketing check · /, '')).slice(0, 160),
        course: { program: 'FT', lesson: 5 }, voice: 'none', score: pct,
        scorecard: { title: 'DOCKETING CHECK', outOf: 5, rows: clean, average: Math.round(avg * 10) / 10, pct }
    });
    Object.assign(body, { program: 'FT', calls: 1, score: pct, findPct: 0, authPct: 0, actionPct: 0, avgSeconds: 0 });
    return {};
}
