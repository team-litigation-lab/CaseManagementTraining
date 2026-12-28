/* =========================================================
   LSH CaseWorX — 👥 TRAINEE CASES (trainers only)
   ---------------------------------------------------------
   Every case a trainee has saved, grouped by trainee (name and
   Batch ID), the trainee with the newest activity first. Opened
   from the sidebar's Trainer tools (👥 Trainee Cases); it is a tab
   of the Case Library window, like the Intake folder.
     - Search: trainee, batch, client, Case ID, Training Library file.
     - Batch chips (no <select>: the case editor saves every select
       on the page by position, see case-library.js).
     - 👁 View opens the case read-only (app.js openCaseLogsFullView,
       the case-logs-view-modal), so a trainer can't change it by
       accident. ✏ Open in editor opens it in the editor (loadCase),
       after asking: the case stays the trainee's (the server never
       changes a case's owner on a save) and each save is kept in
       its versions.
   A trainee's case on a Training Library file (?library=MC-xx) is
   their work too: it is listed, tagged with the file.
   No new endpoint: /api/case-repository already sends an Admin
   every case (_repoCache in app.js), and /api/users (Admins only)
   gives the names, batches and which accounts are trainers.
   Trainees, and a trainer's Trainee view, never get the button or
   the tab (isAdmin() reads the Trainee view as a trainee).
   A link ?traineeCase=<Case ID> (the course's 📄 Case Output Summary)
   opens the tab searched to that Case ID once the cases are loaded,
   and 👁 View on it when exactly one case has that ID; for anyone
   but a trainer it does nothing.
   ========================================================= */
(function () {
    'use strict';
    const $id = (id) => document.getElementById(id);
    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
    const session = () => (typeof getSession === 'function' ? getSession() : null);
    const isAdmin = () => { const s = session(); return !!(s && s.userType === 'Admin'); };
    const signedIn = () => typeof hasAuthorizedAccess === 'function' && hasAuthorizedAccess();
    const repo = () => (typeof _repoCache !== 'undefined' && Array.isArray(_repoCache) ? _repoCache : []);
    const at = (raw) => (typeof seenAt === 'function' ? seenAt(raw) : (Date.parse(String(raw || '').replace(' ', 'T') + 'Z') || 0));
    const when = (raw) => (typeof serverTime === 'function' ? serverTime(raw) : (at(raw) ? new Date(at(raw)).toLocaleString() : '—'));
    const TYPES = { MVA: 'MVA', SNF: 'Slip and Fall', DOG: 'Dog Bite', PRL: 'Premise Liability', OTH: 'Other' };
    // The case type from its Case ID (LSH-2026-MVA-000123); a draft has no ID, so no type yet.
    const typeOf = (caseId) => { const m = /^LSH-\d{4}-([A-Z0-9]+)-\d+$/.exec(String(caseId || '')); return m ? (TYPES[m[1]] || m[1]) : ''; };

    // users: username -> { name, batch, type } from /api/users (null until loaded); q: the search; batch: the chip.
    const T = { users: null, loading: false, error: '', q: '', batch: '', who: '', acct: '' };

    const css = document.createElement('style');
    css.textContent = `
    .tc-note{font-size:13.5px;font-weight:600;color:#475569;line-height:1.5;margin:0 2px 10px}
    .tc-top{display:flex;gap:8px;align-items:flex-start}
    .tc-top .cl-search{flex:1}
    .tc-top .tc-refresh{border:1px solid #cbd5e1;background:#fff;border-radius:8px;padding:12px 14px;font-size:13px;font-weight:800;cursor:pointer;color:#1E2340}
    .tc-top .tc-refresh:hover{border-color:#DB8437}
    .tc-group{border:1px solid #e2e8f0;border-radius:10px;margin:0 0 12px;background:#f8fafc;overflow:hidden}
    .tc-ghead{display:flex;align-items:center;gap:10px;flex-wrap:wrap;background:#1E2340;color:#fff;padding:9px 12px;border-left:4px solid #DB8437}
    .tc-ghead .nm{font-weight:800;font-size:16px}
    .tc-ghead .batch{font-family:'IBM Plex Mono',monospace;font-size:12px;font-weight:800;background:rgba(219,132,55,.22);color:#fde7b0;border:1px solid rgba(219,132,55,.6);border-radius:999px;padding:2px 9px}
    .tc-ghead .cnt{margin-left:auto;font-size:12.5px;font-weight:800;color:#fde7b0}
    .tc-ghead .last{font-size:12.5px;font-weight:700;color:#cbd5e1}
    .tc-cases{padding:8px 8px 0}
    .tc-cases .cl-row{grid-template-columns:minmax(0,1fr) 190px auto}
    .tc-cases .act button.alt{background:#fff;color:#1E2340;border:1px solid #cbd5e1}
    .tc-cases .act button.alt:hover{border-color:#DB8437}
    .cl-tag.lib{background:#fff7ed;color:#c2410c;border:1px solid #fed7aa}
    .cl-tag.final{background:#ecfdf5;color:#047857;border:1px solid #a7f3d0}
    #case-logs-view-modal.tc-front{z-index:2995 !important}
    @media (max-width:720px){.tc-cases .cl-row{grid-template-columns:minmax(0,1fr) auto}}
    `;
    document.head.appendChild(css);

    /* ---------- the people ---------- */
    const me = () => (session() || {}).username || '';
    async function loadUsers(force) {
        if (T.loading || (T.users && !force && T.who === me()) || !isAdmin()) return;
        T.loading = true;
        try {
            const res = await fetch('/api/users', { credentials: 'include' });
            const data = await res.json();
            if (!res.ok || !Array.isArray(data)) throw new Error((data && data.error) || 'Could not load the trainees.');
            const map = {};
            data.forEach(u => { map[u.username] = { name: u.full_name || [u.first_name, u.last_name].filter(Boolean).join(' '), batch: u.batch_id || '', type: u.user_type || '' }; });
            T.users = map; T.error = ''; T.who = me();
        } catch (e) { T.error = e.message || 'Could not load the trainees.'; }
        T.loading = false;
        paintButton(); repaint(); deepLink();
    }

    // The trainees' cases, grouped: [{ username, name, batch, cases (newest first), last }], newest activity first.
    // A trainer's own cases and other trainers' cases aren't trainees' work. Before /api/users answers (or if
    // it can't), every case but the trainer's own is listed under the name it was saved with.
    function groups() {
        const self = me();
        const users = T.users || {};
        const by = new Map();
        repo().forEach(c => {
            const u = users[c.ownerUsername];
            if (c.ownerUsername === self || (u && u.type === 'Admin')) return;
            let g = by.get(c.ownerUsername);
            if (!g) {
                g = { username: c.ownerUsername, name: (u && u.name) || c.submittedBy || c.ownerUsername || 'Unknown trainee', batch: (u && u.batch) || c.ownerBatchId || c.submittedByBatch || '', cases: [] };
                by.set(c.ownerUsername, g);
            }
            g.cases.push(c);
        });
        const list = Array.from(by.values());
        list.forEach(g => { g.cases.sort((a, b) => at(b.updatedAt) - at(a.updatedAt)); g.last = at(g.cases[0].updatedAt); });
        return list.sort((a, b) => b.last - a.last || a.name.localeCompare(b.name));
    }
    const caseCount = () => groups().reduce((n, g) => n + g.cases.length, 0);

    function caseMatches(c, g, q) {
        const text = norm([g.name, g.username, g.batch, c.clientName, c.caseId, c.libraryId, c.phase, typeOf(c.caseId)].join(' | '));
        return q.split(' ').every(w => text.includes(w));
    }
    // The groups the search and the batch chip leave, each with only its matching cases (a search for a
    // trainee's name or batch keeps all their cases).
    function shown() {
        const q = norm(T.q);
        return groups().filter(g => !T.batch || g.batch === T.batch).map(g => {
            if (!q) return g;
            return Object.assign({}, g, { cases: g.cases.filter(c => caseMatches(c, g, q)) });
        }).filter(g => g.cases.length);
    }

    /* ---------- the sidebar button ---------- */
    function paintButton() {
        const tools = $id('sb-trainer'), fc = $id('fc-open-btn');
        if (!tools || !fc) return;
        let b = $id('tc-open-btn');
        if (!b) {
            // In Trainer tools, after the Training Library and the Intake Folder, above the Firm Calendar.
            fc.insertAdjacentHTML('beforebegin', '<button id="tc-open-btn" class="tc-open-btn" onclick="openTraineeCases()" title="Every case your trainees have saved">👥<span class="sb-lbl">Trainee Cases</span><span class="sb-count" id="tc-open-count" title="trainees\' cases"></span></button>');
            b = $id('tc-open-btn');
        }
        b.style.display = signedIn() && isAdmin() ? '' : 'none';
        const n = $id('tc-open-count'); if (n) n.textContent = isAdmin() ? String(caseCount()) : '';
    }

    /* ---------- the tab (case-library.js calls paintTraineeCases) ---------- */
    window.openTraineeCases = function () {
        if (!signedIn() || !isAdmin() || typeof openCaseLibrary !== 'function') return;
        openCaseLibrary('trainees');
    };
    const tabShowing = () => {
        const m = $id('case-library-modal');
        return !!(m && m.classList.contains('open') && $id('tc-list'));
    };
    function repaint() { if (tabShowing()) window.paintTraineeCases($id('cl-filters'), $id('cl-body')); }

    window.paintTraineeCases = function (filters, body) {
        if (!isAdmin()) { filters.innerHTML = ''; body.innerHTML = '<p class="cl-hint">Trainee cases are for trainers.</p>'; return; }
        loadUsers();
        const all = groups();
        const batches = Array.from(new Set(all.map(g => g.batch).filter(Boolean))).sort();
        if (T.batch && !batches.includes(T.batch)) T.batch = '';
        const chips = [['', `All batches (${all.length})`]].concat(batches.map(b => [b, `${b} (${all.filter(g => g.batch === b).length})`]));
        filters.innerHTML = `
            <p class="tc-note">Every case your trainees have saved, by trainee. <b>👁 View</b> opens a case read-only, so nothing can be changed by accident.</p>
            <div class="tc-top">
                <input type="search" id="tc-q" class="cl-search" placeholder="Search trainee, batch, client, Case ID…" value="${esc(T.q)}" oninput="tcSearch(this.value)" autocomplete="off" spellcheck="false" aria-label="Search trainees' cases">
                <button class="tc-refresh" onclick="tcRefresh()" title="Load the cases again">↻</button>
            </div>
            <div class="cl-chips" id="tc-batches" role="group" aria-label="Batch">${chips.map(([k, l]) => `<button class="${T.batch === k ? 'on' : ''}" data-batch="${esc(k)}" onclick="tcBatch(this.dataset.batch)">${esc(l)}</button>`).join('')}</div>`;
        body.innerHTML = '<div id="tc-list"></div>';
        paintList();
    };
    window.tcSearch = function (v) { T.q = v; paintList(); };
    window.tcBatch = function (b) { T.batch = b || ''; repaint(); };
    window.tcRefresh = function () { loadUsers(true); if (typeof refreshRepoCache === 'function') refreshRepoCache(); };

    function caseRow(c) {
        const tags = `<span class="cl-tag saved">${c.caseId ? esc(c.caseId) : 'NO CASE ID YET'}</span>`
            + (c.isDraft ? '<span class="cl-tag draft">DRAFT</span>' : '<span class="cl-tag final">SAVED</span>')
            + (c.libraryId ? `<span class="cl-tag lib" title="Their case on this Training Library file">TRAINING LIBRARY · ${esc(c.libraryId)}</span>` : '');
        const meta = [typeOf(c.caseId), c.phase, c.dateOfLoss && `DOL ${c.dateOfLoss}`].filter(Boolean).map(esc).join(' · ');
        return `<div class="cl-row" data-tc-case="${Number(c.id)}">
            <div><div>${tags}</div><div class="nm">${esc(c.clientName || 'Unnamed Client')}</div>${meta ? `<div class="sm">${meta}</div>` : ''}</div>
            <div class="dol">Last updated<b>${esc(when(c.updatedAt))}</b></div>
            <div class="act"><button onclick="tcView(${Number(c.id)})" title="Read-only: nothing can be changed">👁 View</button><button class="alt" onclick="tcEdit(${Number(c.id)})" title="Open it in the case editor">✏ Open in editor</button></div>
        </div>`;
    }
    function paintList() {
        const el = $id('tc-list'); if (!el) return;
        const all = groups();
        if (!all.length) {
            el.innerHTML = `<p class="cl-hint">${T.error ? esc(T.error) + ' ' : ''}No trainee has saved a case yet.</p>`;
            return;
        }
        const list = shown();
        const n = list.reduce((s, g) => s + g.cases.length, 0);
        if (!list.length) { el.innerHTML = '<p class="cl-hint">No trainee\'s cases match. Try a last name, a batch, a client or a Case ID.</p>'; return; }
        el.innerHTML = `<p class="tc-note">${list.length} trainee${list.length === 1 ? '' : 's'} · ${n} case${n === 1 ? '' : 's'}. The trainee with the newest activity is first.${T.error ? ' <b>' + esc(T.error) + '</b>' : ''}</p>`
            + list.map(g => {
                const drafts = g.cases.filter(c => c.isDraft).length;
                const saved = g.cases.length - drafts;
                return `<section class="tc-group" data-tc-trainee="${esc(g.username)}">
                    <div class="tc-ghead">
                        <span class="nm">${esc(g.name)}</span>
                        ${g.batch ? `<span class="batch">Batch ${esc(g.batch)}</span>` : ''}
                        <span class="last">Last activity ${esc(when(g.cases[0].updatedAt))}</span>
                        <span class="cnt" data-tc-count>${g.cases.length} case${g.cases.length === 1 ? '' : 's'} · ${saved} saved · ${drafts} draft${drafts === 1 ? '' : 's'}</span>
                    </div>
                    <div class="tc-cases">${g.cases.map(caseRow).join('')}</div>
                </section>`;
            }).join('');
    }

    const find = (id) => repo().find(c => c.id === id);
    // Read-only, over the Case Library window.
    window.tcView = function (id) {
        if (!isAdmin() || typeof openCaseLogsFullView !== 'function') return;
        const m = $id('case-logs-view-modal'); if (m) m.classList.add('tc-front');
        openCaseLogsFullView(id);
    };
    // Closing that view (its Close button or Escape) goes back to the trainee list it was opened from, not the editor.
    const closeView = window.closeCaseLogsView;
    if (typeof closeView === 'function') window.closeCaseLogsView = function () {
        const m = $id('case-logs-view-modal'), fromList = !!(m && m.classList.contains('tc-front'));
        const r = closeView.apply(this, arguments);
        if (fromList) {
            m.classList.remove('tc-front');
            if (isAdmin() && typeof openCaseLibrary === 'function' && !tabShowing()) openCaseLibrary('trainees');
        }
        return r;
    };
    // In the editor, after asking: the case stays the trainee's.
    window.tcEdit = function (id) {
        if (!isAdmin()) return;
        const c = find(id); if (!c) return;
        const who = (T.users && T.users[c.ownerUsername] && T.users[c.ownerUsername].name) || c.submittedBy || c.ownerUsername;
        if (!confirm(`Open ${c.clientName || 'this case'} in the editor?\n\nIt is ${who}'s case. Anything you save goes into their case (it stays theirs, and every save is kept in its versions). To read it without any risk of changing it, use 👁 View.`)) return;
        if (typeof caseLibraryOpen === 'function') caseLibraryOpen('saved', id);
    };

    // The saved-case list refreshes every minute and after each save (app.js refreshRepoCache, which calls
    // renderCaseLibrary): keep the count and the open tab up to date.
    const prev = window.renderCaseLibrary;
    window.renderCaseLibrary = function () {
        if (typeof prev === 'function') prev.apply(this, arguments);
        // another account signed in (or out): the people are loaded again for it
        if (T.acct !== me()) { T.acct = me(); T.users = null; T.error = ''; T.who = ''; T.q = ''; T.batch = ''; }
        if (signedIn() && isAdmin() && !T.users && !T.error) loadUsers();
        paintButton();
        if (tabShowing()) paintList();
        deepLink();
    };

    // ?traineeCase=<Case ID>: open the tab searched to it once the cases and people are loaded (a trainer only), then
    // 👁 View the case when one case has that ID. Taken from the address once used, so a reload doesn't open it again.
    let wanted = (() => { try { return String(new URLSearchParams(location.search).get('traineeCase') || '').trim().slice(0, 64); } catch (e) { return ''; } })();
    function deepLink() {
        if (!wanted || !signedIn()) return;
        if (!isAdmin()) { wanted = ''; return; }
        if (!T.users || !repo().length || typeof openCaseLibrary !== 'function') return;
        const id = wanted; wanted = '';
        try { const u = new URL(location.href); u.searchParams.delete('traineeCase'); history.replaceState(history.state, '', u.pathname + u.search + u.hash); } catch (e) { /* keep the address */ }
        T.q = id; T.batch = '';
        window.openTraineeCases();
        const hits = repo().filter(c => String(c.caseId || '').toUpperCase() === id.toUpperCase());
        if (hits.length === 1) setTimeout(() => window.tcView(hits[0].id), 50);
    }

    function init() {
        T.acct = me();
        paintButton();
        if (signedIn() && isAdmin()) loadUsers();
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
