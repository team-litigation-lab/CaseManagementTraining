// POST /api/course-cases — the Case Management Training course reads each trainee's John Doe case file, to grade it.
//
// Server to server: the course's Worker calls this every hour with the LSH Training Portal's system ticket (the
// same sign-in secret the Portal and the courses share, functions/_portal.js). No browser ever calls it, so it
// sends no CORS headers (a page on another site can't read the answer), and it sets no session cookie.
//
//   Authorization: Bearer <ticket>     a SYSTEM ticket, payload {"r":"s","p":"course-cases","exp":<ms>,"j":"<random>"},
//                                      at most 10 minutes ahead; anything else (a trainee's or an administrator's
//                                      ticket, another tool's system ticket, a bad signature, expired) → 401
//                                      {success:false, code, error}. With no PORTAL_SSO_SECRET here the Portal
//                                      checks it (/api/verify-ticket), as it does for sign-in; the Portal not
//                                      answering → 503 code "unreachable" (try again later, not a refusal).
//   body {"trainees":[{"key","first","last","batch","u","caseId"?}, …]}   caseId: the Case ID the trainee pasted in the
//     course; that case comes first in cases (pasted:true) when it is the trainee's own, and the result says pastedFound.
//   At most 200 trainees (more → 400). key is the course's own
//                                      id, echoed back; u (the Portal account id) is accepted and not used: the CMS
//                                      keeps no Portal id, and sign-in finds the account by name and batch alone.
//   200 {"success":true,"at":<ms>,"results":[{"key","found","username","status","why","cases":[…]}]}
//     found:false, why "no-account"  nobody under that name (nor the account sign-in would make for them);
//     found:false, why "ambiguous"   several accounts have the name and nothing tells them apart (sign-in refuses too);
//     cases: that account's John Doe cases, newest saved first, at most 3:
//       {id, caseId, clientName, phase, isDraft, updatedAt, content, fields}   content as the case editor saved it, and
//       fields: the same read back as named fields (functions/_case-fields.js; README "What a saved case holds"), since
//       most older fields are saved by a position that moves with the rows before them. A John Doe case is one whose client name has the words "john" and "doe" in any
//       order ("John Doe", "Doe, John", "John A. Doe", "JOHN DOE JR."): the trainee opens it themselves with 📝 New Intake.
//       No Training Library file is John Doe's (MC-53 and MC-61 were renamed so his Conflict Check comes back clear).
//
// The trainee is found the way /api/portal-login finds them when they sign in (functions/_trainee-lookup.js), so
// the case graded is in the account they work in. Read-only: it never makes, approves or changes an account, logs
// nothing and touches no heartbeat. Two reads in all: one for the accounts, one for the cases (the usernames sent
// in groups that fit D1's bound-parameter limit, all in one batch).
import { json } from '../_utils.js';
import { readPortalTicket } from '../_portal.js';
import { cleanGuestBatch, guestUsername, isGuestUsername } from '../_guest.js';
import { pickTraineeAccount } from '../_trainee-lookup.js';
import { caseFields } from '../_case-fields.js';

export const MAX_TRAINEES = 200;
export const CASES_PER_TRAINEE = 3;
const PURPOSE = 'course-cases';
const MAX_BODY = 256 * 1024;
const PER_QUERY = 90;   // D1 binds at most 100 parameters a statement

const refuse = (status, code, error) => json({ success: false, code, error }, status, { 'Cache-Control': 'no-store' });

// The client name as words: punctuation and spacing don't matter ("Doe, John" is " doe john ").
const WORDS = `(' ' || lower(replace(replace(replace(replace(replace(replace(replace(client_name, ',', ' '), '.', ' '), ';', ' '), '(', ' '), ')', ' '), '/', ' '), char(9), ' ')) || ' ')`;

export async function onRequestPost({ request, env }) {
    const m = /^Bearer\s+(\S+)$/i.exec(String(request.headers.get('Authorization') || '').trim());
    if (!m) return refuse(401, 'missing', 'A system ticket is required (Authorization: Bearer <ticket>).');
    const why = {};
    const who = await readPortalTicket(env, m[1], why);
    if (!who) {
        if (why.r === 'unreachable') return refuse(503, 'unreachable', 'The LSH Training Portal could not be reached to check the ticket. Try again later.');
        return refuse(401, why.r || 'format', why.r === 'signature' ? 'The ticket\'s signature is not good: the course and CaseWorX need the same sign-in secret.'
            : why.r === 'expired' ? 'The ticket has expired (or is dated too far ahead).' : 'The ticket could not be read.');
    }
    if (!who.system) return refuse(401, 'not-system', 'Only the Portal\'s system ticket can read case files here.');
    if (who.purpose && who.purpose !== PURPOSE) return refuse(401, 'wrong-purpose', 'This system ticket is for another tool.');

    let body;
    try {
        const text = await request.text();
        if (text.length > MAX_BODY) return refuse(413, 'too-large', 'The request is too large.');
        body = JSON.parse(text);
    } catch (e) { return refuse(400, 'bad-body', 'Invalid request body.'); }
    const list = body && body.trainees;
    if (!Array.isArray(list)) return refuse(400, 'bad-body', 'trainees must be a list.');
    if (list.length > MAX_TRAINEES) return refuse(400, 'too-many', `At most ${MAX_TRAINEES} trainees a call.`);

    const db = env.DB;
    const asked = list.map(t => {
        t = t && typeof t === 'object' ? t : {};
        return { key: String(t.key == null ? '' : t.key).slice(0, 200), first: String(t.first || '').trim().slice(0, 60), last: String(t.last || '').trim().slice(0, 60), batch: cleanGuestBatch(t.batch) || '',
            // the Case ID the trainee pasted in the course (optional): that case is read too, if it is theirs
            caseId: String(t.caseId || '').trim().toUpperCase().slice(0, 40) };
    });

    // 1. the accounts: registered trainees (found by name) and the accounts sign-in made from a ticket (by username)
    let rows = [];
    if (asked.length) {
        const r = await db.prepare(
            `SELECT id, first_name, mi, last_name, suffix, user_type, batch_id, username, status FROM users
             WHERE user_type = 'Trainee' OR username LIKE 'guest-%' LIMIT 10000`
        ).all();
        rows = (r && r.results) || [];
    }
    const registered = rows.filter(u => u.user_type === 'Trainee' && !isGuestUsername(u.username));
    const byUsername = new Map(rows.map(u => [String(u.username).toLowerCase(), u]));
    const resolved = asked.map(t => {
        if (!t.first || !t.last) return { t, why: 'no-account' };
        const picked = pickTraineeAccount(registered, t);
        if (picked.user) return { t, user: picked.user };
        if (picked.ambiguous) return { t, why: 'ambiguous' };
        const guest = byUsername.get(guestUsername(`${t.first} ${t.last}`, t.batch));
        return guest ? { t, user: guest } : { t, why: 'no-account' };
    });

    // 2. their John Doe cases, the newest three each (worked out in the query, so no other case's content is read out)
    const names = [...new Set(resolved.filter(x => x.user).map(x => x.user.username))];
    const byOwner = new Map();
    if (names.length) {
        const statements = [];
        for (let i = 0; i < names.length; i += PER_QUERY) {
            const part = names.slice(i, i + PER_QUERY);
            statements.push(db.prepare(
                `SELECT id, owner_username, case_id, client_name, phase, is_draft, updated_at, content FROM (
                     SELECT id, owner_username, case_id, client_name, phase, is_draft, updated_at, content,
                            ROW_NUMBER() OVER (PARTITION BY owner_username ORDER BY updated_at DESC, id DESC) AS rn
                     FROM case_repository
                     WHERE owner_username IN (${part.map(() => '?').join(', ')})
                       AND ${WORDS} LIKE '% john %' AND ${WORDS} LIKE '% doe %'
                       -- (not work on a Training Library file: one saved before MC-53/MC-61 were renamed still says John Doe)
                       AND (CASE WHEN json_valid(content) THEN json_extract(content, '$.trainingLibraryId') END) IS NULL
                 ) WHERE rn <= ${CASES_PER_TRAINEE} ORDER BY owner_username, rn`
            ).bind(...part));
        }
        // the pasted Case IDs, one statement (read whoever owns it; kept below only when it is the trainee's own)
        const pasters = new Map();   // Case ID → the usernames that pasted it
        resolved.filter(x => x.user && x.t.caseId).forEach(x => pasters.set(x.t.caseId, (pasters.get(x.t.caseId) || new Set()).add(x.user.username)));
        const pasted = [...pasters.keys()];
        for (let i = 0; i < pasted.length; i += PER_QUERY) {
            const part = pasted.slice(i, i + PER_QUERY);
            statements.push(db.prepare(
                `SELECT id, owner_username, case_id, client_name, phase, is_draft, updated_at, content, 1 AS pasted FROM case_repository
                 WHERE upper(case_id) IN (${part.map(() => '?').join(', ')})`
            ).bind(...part));
        }
        const outs = typeof db.batch === 'function' ? await db.batch(statements) : await Promise.all(statements.map(s => s.all()));
        const owners = new Set(names);
        outs.forEach(o => ((o && o.results) || []).forEach(row => {
            if (!owners.has(row.owner_username)) return;
            // a pasted Case ID that isn't the paster's own case: never read out
            if (row.pasted && !(pasters.get(String(row.case_id || '').toUpperCase()) || new Set()).has(row.owner_username)) return;
            const list0 = byOwner.get(row.owner_username) || [];
            if (list0.some(c => c.id === row.id)) { if (row.pasted) list0.find(c => c.id === row.id).pasted = true; return; }
            let content = {};
            try { content = JSON.parse(row.content); } catch (e) { content = {}; }
            const list = byOwner.get(row.owner_username) || [];
            let fields = null;
            try { fields = caseFields(content); } catch (e) { /* content the reader can't follow: the raw content is still there */ }
            const item = { id: row.id, caseId: row.case_id || null, clientName: row.client_name || '', phase: row.phase || '', isDraft: !!row.is_draft, updatedAt: row.updated_at, content, fields };
            if (row.pasted) { item.pasted = true; list.unshift(item); } else list.push(item);
            byOwner.set(row.owner_username, list);
        }));
    }

    const results = resolved.map(({ t, user, why: w }) => user
        ? Object.assign({ key: t.key, found: true, username: user.username, status: user.status || null, why: null, cases: byOwner.get(user.username) || [] },
            // the pasted Case ID: found among their own cases, or not (no such case, or it is someone else's: never said which)
            t.caseId ? { pastedCaseId: t.caseId, pastedFound: (byOwner.get(user.username) || []).some(c => c.pasted) } : {})
        : { key: t.key, found: false, username: null, status: null, why: w, cases: [] });
    return json({ success: true, at: Date.now(), results }, 200, { 'Cache-Control': 'no-store' });
}
