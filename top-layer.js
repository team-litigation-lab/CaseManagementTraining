/* =========================================================
   LSH CaseWorX — THE TOP LAYER: which window is in front
   ---------------------------------------------------------
   The page's windows and panels (the Case Library, the read-only case view, the Training Library, the
   Call Simulator, New Intake…) each listen for Escape on their own, and some sit over others (the
   read-only view a trainer opens from 👥 Trainee Cases is over the Case Library). Escape must close only
   the one in front, so the layer that was on top when Escape went down is recorded first (window,
   capture phase: before any handler closes anything) and each handler asks for it:
     lshTopLayer()   the window or panel in front now (a fixed element, z-index 1000 or more, at least
                     240 × 240 px on screen), or null;
     lshEscapeTop()  the one that was in front when the last Escape was pressed.
   ========================================================= */
(function () {
    'use strict';
    function lshTopLayer() {
        const W = window.innerWidth, H = window.innerHeight;
        let top = null, topZ = -Infinity;
        for (const el of document.body.querySelectorAll('*')) {
            const cs = getComputedStyle(el);
            if (cs.position !== 'fixed' || cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue;
            const z = parseInt(cs.zIndex, 10); if (!(z >= 1000)) continue;
            const r = el.getBoundingClientRect();
            if (Math.min(r.right, W) - Math.max(r.left, 0) < 240 || Math.min(r.bottom, H) - Math.max(r.top, 0) < 240) continue;
            if (z >= topZ) { top = el; topZ = z; }   // the same z: the later one is painted over
        }
        return top;
    }
    let escTop = null;
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape') escTop = lshTopLayer(); }, true);
    window.lshTopLayer = lshTopLayer;
    window.lshEscapeTop = () => escTop;
})();
