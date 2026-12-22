// Not a routed endpoint (the leading _ keeps Pages from mapping a URL to it).
//
// A daily allowance per trainee for the paid AI reviews that had no limit: the Intake folder's automatic review
// (/api/intake-files, Claude on the whole intake or document) and the Doc Hub document review that runs when a saved
// case's Doc Hub changes (/api/case-repository → _ai-review.js). Without it one trainee pressing ↻ Review again, or
// saving over and over, could run up any number of paid reviews.
//
// Each use counts in ai_daily_use (one row per trainee, feature and UTC day; the table is made on first use). Trainers
// (Admins) are never counted. The limits are Pages variables, with these defaults:
//   INTAKE_REVIEW_DAILY_LIMIT   25 intake reviews per trainee per day
//   CASE_REVIEW_DAILY_LIMIT     25 Doc Hub reviews per trainee per day
// (/api/call-ai and /api/live-call have their own per-user limits: requests per 10 minutes, live calls per hour.)
const DDL = `CREATE TABLE IF NOT EXISTS ai_daily_use (
    username TEXT NOT NULL,
    feature TEXT NOT NULL,
    day TEXT NOT NULL,
    hits INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (username, feature, day)
)`;
export const DAILY = {
    intake: { env: 'INTAKE_REVIEW_DAILY_LIMIT', def: 25, what: 'automatic intake reviews' },
    'case-doc': { env: 'CASE_REVIEW_DAILY_LIMIT', def: 25, what: 'automatic Doc Hub reviews' },
};
export const dailyLimit = (env, feature) => {
    const f = DAILY[feature], v = parseInt(env && env[f.env], 10);
    return Number.isFinite(v) && v >= 0 ? v : f.def;
};
export const limitMessage = (env, feature) =>
    `You've used today's ${dailyLimit(env, feature)} ${DAILY[feature].what}. They start again tomorrow (00:00 UTC); a trainer can still run one for you.`;

// Counts one use for this person today. → { ok: true } (go ahead) | { ok: false, limit, error } (today's are used up).
// A trainer is never counted. If the counter itself fails, the review goes ahead (never take the feature down over it).
export async function useDaily(env, session, feature) {
    if (!session || session.userType === 'Admin') return { ok: true };
    const limit = dailyLimit(env, feature);
    try {
        await env.DB.prepare(DDL).run();
        const row = await env.DB.prepare(`INSERT INTO ai_daily_use (username, feature, day, hits) VALUES (?, ?, date('now'), 1)
            ON CONFLICT(username, feature, day) DO UPDATE SET hits = hits + 1 RETURNING hits`).bind(session.username, feature).first();
        if (Math.random() < 0.02) await env.DB.prepare(`DELETE FROM ai_daily_use WHERE day < date('now', '-7 days')`).run();
        if (row && row.hits > limit) return { ok: false, limit, error: limitMessage(env, feature) };
        return { ok: true };
    } catch (e) {
        console.error('ai-quota: the daily counter failed', e);
        return { ok: true };
    }
}
