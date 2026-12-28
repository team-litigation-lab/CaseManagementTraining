/* 🛡 lsh-no-copy-wire.js — tells js/lsh-no-copy.js who is signed in to CaseWorX (load it after app.js and js/lsh-no-copy.js).
   A signed-in trainee gets the watermark with their name and the copy / print / screenshot guards; a trainer (Admin),
   also in 👁 Trainee view, and the sign-in screen get neither.
   Every change of who this tab is (sign-in by the Portal's ticket or the admin password, a session restored from the
   cookie, Log Out, an expired or taken-over session, Trainee view's reload) ends in applySessionUI(), so this wraps it
   and reads the real session (getRealSession: a trainer in Trainee view is still a trainer). */
(function () {
    if (!window.lshNoCopy || typeof window.applySessionUI !== 'function') return;
    let last = null;
    function sync() {
        let s = null;
        try { s = typeof getRealSession === 'function' ? getRealSession() : null; } catch (e) { s = null; }
        const type = s && s.userType ? String(s.userType) : '';
        const name = s ? String(s.fullName || s.username || '') : '';
        const sig = type + '|' + name;
        if (sig === last) return;
        last = sig;
        if (type === 'Trainee') window.lshNoCopy.setUser({ role: 'trainee', name });
        else if (type === 'Admin') window.lshNoCopy.setUser({ role: 'trainer', name });
        else window.lshNoCopy.setUser(null);
    }
    const baseApply = window.applySessionUI;
    window.applySessionUI = function () {
        try { return baseApply.apply(this, arguments); } finally { try { sync(); } catch (e) { /* never break the screen */ } }
    };
    sync();
})();
