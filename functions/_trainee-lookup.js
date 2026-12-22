// Which CMS account is a trainee's, from the name and Batch ID the LSH Training Portal vouches for.
//
// One rule, two callers:
//   - functions/api/portal-login.js signs the trainee in to the account it picks (and, with no account, makes one);
//   - functions/api/course-cases.js reads that account's John Doe case for the course's grader (read-only: it never
//     makes, approves or changes an account).
// Both look for the account the same way, so the case the course grades is the case the trainee opens.
//
// pickTraineeAccount(rows, { first, last, batch }) → { user } | { ambiguous: true } | { none: true }
//   rows: registered trainee accounts (user_type 'Trainee', username not 'guest-…'), as users rows;
//   batch: the Portal's Batch ID, cleaned (cleanGuestBatch), '' when there is none.
// Matched by first + last name: capitalisation, accents, a middle initial or a suffix don't matter. When several
// accounts have the name (often the same person registered twice), it narrows them down and never guesses:
//   1. a registration that was declined isn't an account anyone uses, so it is set aside while another is left.
//      This comes BEFORE the Batch ID and not after it: a declined registration carrying the trainee's current
//      batch used to win that narrowing and become the only match, and the account they actually use was dropped
//      for it — which is how a trainee who had just registered on the Portal was told they had been declined;
//   2. the Portal's Batch ID;
//   3. one approved account and the rest still waiting (never signed in, so nothing in them): the approved one.
//      Not when one of them is suspended or revoked: the other account mustn't be a way round that.
// Still more than one: { ambiguous: true }. No account under the name: { none: true } (portal-login then uses, or
// makes, the account guestUsername gives for the name and batch; course-cases only looks it up).
import { batchKey } from './_utils.js';

export const normName = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[.,]/g, ' ').replace(/\s+/g, ' ').trim();

export function nameVariants(u) {
    const f = normName(u.first_name), m = normName(u.mi), l = normName(u.last_name), x = normName(u.suffix);
    const out = new Set([`${f} ${l}`]);
    if (m) out.add(`${f} ${m} ${l}`);
    if (x) { out.add(`${f} ${l} ${x}`); if (m) out.add(`${f} ${m} ${l} ${x}`); }
    return out;
}

export function pickTraineeAccount(rows, { first, last, batch }) {
    const typed = normName(`${first} ${last}`);
    let matches = (rows || []).filter(u => nameVariants(u).has(typed));
    if (matches.length > 1) {
        const notDeclined = matches.filter(u => u.status !== 'Rejected');
        if (notDeclined.length) matches = notDeclined;
    }
    if (matches.length > 1 && batch) {
        const narrowed = matches.filter(u => u.batch_id && batchKey(u.batch_id).includes(batchKey(batch)));
        if (narrowed.length) matches = narrowed;
    }
    if (matches.length > 1 && matches.every(u => u.status === 'Approved' || u.status === 'Pending')) {
        const approved = matches.filter(u => u.status === 'Approved');
        if (approved.length === 1) matches = approved;
    }
    if (matches.length === 1) return { user: matches[0] };
    if (matches.length > 1) return { ambiguous: true };
    return { none: true };
}
