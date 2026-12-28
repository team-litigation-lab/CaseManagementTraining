/* =========================================================
   LSH CaseWorX — SIGN-IN FROM THE LSH TRAINING PORTAL ONLY
   Typing a name no longer signs anyone in: that door (/api/guest-login and
   the name-only form) is gone, so CaseWorX is reached with a CaseWorX account —
   a trainee through the Portal, an admin with the admin password.
   ========================================================= */
/* =========================================================
   LSH TRAINING PORTAL SIGN-IN ONLY (see functions/_portal.js, functions/api/portal-login.js)
   Trainees sign in once on the Portal and open CaseWorX from there; the link carries a signed, short-lived
   ticket (?ticket=…) that signs them in here. Nobody is signed in by a typed name or a username alone.
   Without a ticket (and without a session) the sign-in screen is replaced by a pointer to the Portal;
   trainers and admins still use the admin password ("Trainer or admin?").
   ========================================================= */
(function () {
    'use strict';
    const PORTAL_LOGIN = 'https://cm-training-activity.pages.dev/trainee-login.html';
    // Single sign-on: the Portal's launch signs a trainee who is logged in there straight back in here with a ticket
    // (functions/api/launch.js in the Portal); one who isn't logged in there is told to log in first.
    const PORTAL_LAUNCH = 'https://cm-training-activity.pages.dev/api/launch?tool=cms';
    const BOUNCE_KEY = 'lsh-sso-bounce';
    let portalOnly = false, dismissed = false, busy = false, notice = '';
    const params = new URLSearchParams(location.search);
    const ticket = params.get('ticket') || '';
    if (ticket) { try { const u = new URL(location.href); u.searchParams.delete('ticket'); history.replaceState(history.state, '', u.pathname + (u.search || '') + u.hash); } catch (e) { /* keep the address as is */ } }

    function card(html) {
        let el = document.getElementById('portal-only-overlay');
        if (!el) {
            el = document.createElement('div');
            el.id = 'portal-only-overlay';
            el.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#081226;display:flex;align-items:center;justify-content:center;padding:20px;font-family:Arial,Helvetica,sans-serif';
            document.body.appendChild(el);
        }
        el.innerHTML = '<div style="max-width:420px;width:100%;background:#0f2148;color:#fff;border-radius:16px;padding:32px 28px;text-align:center">' + html + '</div>';
        return el;
    }
    const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    function showNotice() {
        if (dismissed) return;
        const el = card('<h1 style="font-size:22px;margin:0 0 10px">LSH CaseWorX™</h1>'
            + (notice ? '<p style="color:#fca5a5;font-size:14px;margin:0 0 14px">' + esc(notice) + '</p>' : '')
            + '<p style="color:#cbd5e1;font-size:14px;line-height:1.5;margin:0 0 22px">You sign in once, on the LSH Training Portal, and open CaseWorX from there. There is no separate sign-in here.</p>'
            + '<a href="' + PORTAL_LOGIN + '" style="display:block;background:linear-gradient(180deg,#fde7b0 0%,#f5c451 50%,#e0a43a 100%);color:#1E2340;font-weight:700;text-decoration:none;padding:12px;border-radius:10px">Go to the LSH Training Portal</a>'
            + '<p style="margin:22px 0 0;font-size:12px;color:#94a3b8">Trainer or admin? <a href="#" id="portal-admin-link" style="color:#fff;font-weight:700">Sign in with the admin password</a></p>');
        const a = el.querySelector('#portal-admin-link');
        if (a) a.onclick = (e) => { e.preventDefault(); openAdminLogin(); };
    }
    // An administrator without a ticket (a direct visit, ?admin=1) types the admin password: straight to the Admin Portal sign-in.
    // (An administrator signed in on the Portal arrives with an admin ticket instead: functions/api/portal-login.js.)
    function openAdminLogin() {
        dismissed = true;
        const o = document.getElementById('portal-only-overlay'); if (o) o.remove();
        if (typeof window.showLoginView === 'function') window.showLoginView();
        if (typeof window.switchPortalTab === 'function') window.switchPortalTab('Admin');
    }
    const wantAdmin = params.get('admin') === '1';
    if (wantAdmin) { try { const u = new URL(location.href); u.searchParams.delete('admin'); history.replaceState(history.state, '', u.pathname + (u.search || '') + u.hash); } catch (e) { /* keep the address */ } }
    const session = () => { try { return typeof getSession === 'function' ? getSession() : null; } catch (e) { return null; } };

    // ?admin=1: an administrator arriving from a course or the Portal. A trainee session left in this browser
    // by an earlier ticketed launch (a test, a shared computer) is signed out first — session and server cookie
    // both — or the CMS would open as that trainee and the admin password prompt would never show. An admin
    // already signed in here is left alone.
    function adminArrived() {
        const s = session();
        if (s && s.userType === 'Admin') return;
        if (!s) { openAdminLogin(); return; }
        const done = () => openAdminLogin();
        try {
            if (typeof logoutSession === 'function') { Promise.resolve(logoutSession()).then(done, done); return; }
            if (typeof clearSession === 'function') clearSession();
            if (typeof applySessionUI === 'function') applySessionUI();
        } catch (e) { /* fall through to the admin prompt either way */ }
        done();
    }

    // ⏱ The sign-in never waits forever: a slow moment on the server (a cold start, a busy database) left trainees on
    // "Signing you in…" with nothing to do. After 6 s the card says it is still working; after 20 s the request is given
    // up and the card offers ↻ Try again (the same ticket: a trainee's is good for 5 minutes) and the way back to the Portal.
    const SLOW_MS = 6000, GIVE_UP_MS = 20000;
    function timedOut() {
        const el = card('<h1 style="font-size:20px;margin:0 0 8px">CaseWorX is taking too long</h1>'
            + '<p style="color:#cbd5e1;font-size:14px;line-height:1.5;margin:0 0 18px">The sign-in didn\'t finish. Try again, or open CaseWorX from the LSH Training Portal once more.</p>'
            + '<button type="button" id="sso-retry" style="display:block;width:100%;border:0;cursor:pointer;font:inherit;background:linear-gradient(180deg,#fde7b0 0%,#f5c451 50%,#e0a43a 100%);color:#1E2340;font-weight:700;padding:12px;border-radius:10px;margin:0 0 10px">↻ Try again</button>'
            + '<a href="' + launchUrl() + '" style="display:block;color:#fff;font-weight:700;text-decoration:none;padding:11px;border-radius:10px;border:1.5px solid rgba(245,196,81,.6)">Open from the LSH Training Portal</a>');
        const b = el.querySelector('#sso-retry'); if (b) b.onclick = () => signInFromTicket();
    }
    // 🪄 The card stays up while the signed-in page draws itself (the sidebar's case-library line, the timer, the
    // trainer's tools all arrive a moment apart): it fades once the page has been still for a quarter second (never
    // longer than 1.5 s), so the trainee sees CaseWorX arrive whole rather than the sidebar jumping as each piece lands.
    function settleThenRemove(o, then) {
        if (!o) { if (then) then(); return; }
        let quiet = null, done = false;
        const finish = () => {
            if (done) return; done = true; mo.disconnect(); clearTimeout(quiet); clearTimeout(cap);
            o.style.transition = 'opacity .18s ease'; o.style.opacity = '0';
            setTimeout(() => { o.remove(); if (then) then(); }, 190);
        };
        const mo = new MutationObserver(m => { if (m.some(r => !o.contains(r.target))) { clearTimeout(quiet); quiet = setTimeout(finish, 250); } });
        mo.observe(document.getElementById('sidebar') || document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'hidden', 'style'] });   // (the sidebar: where the pieces land; the ticking clock isn't in it)
        quiet = setTimeout(finish, 250);
        const cap = setTimeout(finish, 1500);
    }
    async function signInFromTicket() {
        busy = true;
        card('<h1 style="font-size:20px;margin:0 0 8px">Signing you in…</h1><p id="sso-wait" style="color:#cbd5e1;font-size:14px;margin:0">Opening CaseWorX from the LSH Training Portal.</p>');
        // ⚡ The page's head may already have sent this ticket (index.html, window.lshEarlySignIn): its answer is used,
        // once. ↻ Try again sends it afresh.
        const early = window.lshEarlySignIn && window.lshEarlySignIn.ticket === ticket ? window.lshEarlySignIn : null;
        window.lshEarlySignIn = null;
        const ctl = early ? early.ctl : typeof AbortController === 'function' ? new AbortController() : null;
        const slow = setTimeout(() => { const w = document.getElementById('sso-wait'); if (w) w.textContent = 'Still signing you in… this can take a few seconds.'; }, SLOW_MS);
        const giveUp = setTimeout(() => { if (ctl) ctl.abort(); }, GIVE_UP_MS);
        let gaveUp = false, settled = false;
        try {
            const res = await (early ? early.answer : fetch('/api/portal-login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include', body: JSON.stringify({ ticket }), signal: ctl ? ctl.signal : undefined }));
            const data = await res.json().catch(() => ({}));
            if (data.code === 'ADMIN_PASSWORD_REQUIRED') { settled = true; adminArrived(); return; }
            if (!res.ok || !data.success) { notice = data.error || 'We couldn’t sign you in from the LSH Training Portal. Open CaseWorX from the Portal again.'; return; }
            const u = data.user;
            settled = true;
            // The ticket decides who this tab is, the trainer's 👁 Trainee view left on in it included.
            try { sessionStorage.removeItem('LSH_TRAINEE_VIEW_V1'); } catch (e) { /* storage off: nothing kept */ }
            setSession({ fullName: u.fullName, batchId: u.batchId, userType: u.userType, username: u.username });
            const o = document.getElementById('portal-only-overlay');
            applySessionUI();
            startHeartbeat();
            refreshSiteState();
            try { sessionStorage.removeItem(BOUNCE_KEY); } catch (e) { /* ignore */ }
            settleThenRemove(o, () => { if (typeof showToast === 'function') showToast('Signed in as ' + u.fullName + '.', 'success'); });
        } catch (e) {
            if (e && e.name === 'AbortError') gaveUp = true;
            notice = 'We couldn’t reach CaseWorX to sign you in. Check your connection and open it from the LSH Training Portal again.';
        } finally {
            clearTimeout(slow); clearTimeout(giveUp);
            busy = false;
            // (Portal-only or not decides what a failed ticket shows)
            if (!settled) signOutBefore().then(() => { if (gaveUp) timedOut(); else statusKnown.then(ticketFailed, ticketFailed); });
        }
    }
    // A ticket decides who this tab is, so one that signed nobody in leaves nobody signed in. A trainer opening CaseWorX
    // from the Portal with a ticket that was refused (used once already, their account suspended) carried on silently as
    // the trainee they had tested with in this browser: the reason was shown only to a tab with no session, and a tab
    // with none asked /api/session, which answered with that trainee's cookie. Signed out first — session and server
    // cookie both, as adminArrived does (logoutSession sends unsaved work first) — then the reason is shown.
    function signOutBefore() {
        try {
            if (session() && typeof logoutSession === 'function') return Promise.resolve(logoutSession()).catch(() => {});
            if (typeof clearSession === 'function') clearSession();   // (also keeps an /api/session answer still on its way out of this tab)
            if (typeof applySessionUI === 'function') applySessionUI();
        } catch (e) { /* the reason is shown either way */ }
        return fetch('/api/logout', { method: 'POST', credentials: 'include' }).then(() => {}, () => {});
    }

    // The ticket didn't sign them in (expired, wrongly signed, or the CMS couldn't reach the Portal).
    // Locked to the Portal: the card pointing there. Otherwise the CMS's own sign-in is still the way
    // in, so leave it up and say why the link didn't work — never tell someone there is no sign-in
    // here while there is one.
    function ticketFailed() {
        if (portalOnly) { showNotice(); return; }
        const o = document.getElementById('portal-only-overlay'); if (o) o.remove();
        if (typeof window.showLoginView === 'function') window.showLoginView();
        if (notice && typeof showToast === 'function') showToast(notice, 'error');
    }

    // A ticket on the address is a trainee arriving on a link from their course, and it is always
    // acted on — whether or not the CMS is locked to Portal sign-in. Being locked in is about which
    // of the CMS's own sign-ins are offered, not about whether a ticket the courses signed is good;
    // gating this on it meant clearing the admin password, or PORTAL_ONLY=off, quietly turned every
    // ticketed course link back into a log-in page (js/lsh-tool-links.js in the course repos puts the
    // ticket on every link out). A ticket also wins over whatever session this browser already has:
    // whoever opened the link is who gets signed in.
    // Locked to the Portal, the Trainee tab asks for nothing: no username, no registration, just the way to the Portal.
    function ssoOnly() {
        const gate = document.getElementById('auth-gate');
        if (gate) gate.classList.add('sso-only');
        const form = document.getElementById('auth-login-view');
        if (form && !document.getElementById('sso-trainee')) {
            const box = document.createElement('div');
            box.id = 'sso-trainee';
            box.className = 'sso-trainee';
            box.innerHTML = '<p class="auth-hint">Trainees are signed in with the account they use on the LSH Training Portal. There is no username to type here.</p>'
                + '<a class="auth-submit sso-go" href="' + launchUrl() + '">Sign in with the LSH Training Portal</a>';
            const msg = document.getElementById('auth-login-msg');
            if (msg && msg.nextSibling) form.insertBefore(box, msg.nextSibling); else form.appendChild(box);
        }
    }
    // Where the trainee was heading, when the Portal has a landing for it (the drill); otherwise the CMS's start page.
    function launchUrl() { return PORTAL_LAUNCH + (params.get('drill') === '1' ? '&to=drill' : ''); }
    // No ticket and nobody signed in: off to the Portal, which sends them back signed in. Once in two minutes at most,
    // so a ticket that keeps failing (or a Portal that can't sign them in) never bounces them back and forth.
    function bounceToPortal() {
        let last = 0;
        try { last = Number(sessionStorage.getItem(BOUNCE_KEY) || 0); } catch (e) { /* storage off: go anyway, once */ }
        if (Date.now() - last < 120000) return false;
        try { sessionStorage.setItem(BOUNCE_KEY, String(Date.now())); } catch (e) { /* ignore */ }
        card('<h1 style="font-size:20px;margin:0 0 8px">Signing you in…</h1><p style="color:#cbd5e1;font-size:14px;margin:0">Taking you through the LSH Training Portal, which signs you in with your account.</p>');
        location.replace(launchUrl());
        return true;
    }
    // ⚡ A ticket is sent at once, beside the question of whether the CMS is Portal-only (it used to wait for that answer
    // first: one more trip to the server before the sign-in even started). Only a ticket that fails needs the answer.
    let statusKnown = Promise.resolve();
    function start() {
        if (ticket && !wantAdmin) signInFromTicket();
        statusKnown = fetch('/api/portal-login', { credentials: 'include' }).then((r) => r.json()).then((d) => {
            portalOnly = !!(d && d.portalOnly);
            if (portalOnly) ssoOnly();
            // A tab opened with no session of its own first finds out whether this browser is still signed in
            // (app.js, window.lshSessionRestore: a sign-in outlasts the tab).
            const restored = Promise.resolve(window.lshSessionRestore).catch(() => false);
            if (wantAdmin) restored.then(adminArrived);
            else if (ticket) { /* already on its way (above) */ }
            else if (portalOnly) restored.then(() => { if (!session()) bounceToPortal(); });
            // No ticket, not locked to the Portal (PORTAL_ONLY=off, or no admin password yet): the CMS's own
            // sign-in screen stays, with the username (functions/api/login.js). showNotice() is for a ticket that failed.
        }).catch(() => { if (wantAdmin) adminArrived(); });   // status unknown (a ticket is already being tried)
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
