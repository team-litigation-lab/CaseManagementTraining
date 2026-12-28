/* =========================================================
   LSH CaseWorX — THE CASE STATUS FITS ITS CARD
   ---------------------------------------------------------
   The big status under the case's status picker (#display-phase,
   "BI SETTLEMENT NEGOTIATIONS") is one line. A long status ran past
   the case card's edge and was cut off. Here the line is shown in a
   smaller type until it fits the card, never below 12 px; a short one
   ("INTAKE") keeps the stylesheet's size. Done again when the status
   changes (any file that sets the text) and when the card is resized.
   ========================================================= */
(function () {
    'use strict';
    const MIN = 12;
    let el = null, busy = false;
    function fit() {
        if (!el || busy || !el.isConnected) return;
        busy = true;
        el.style.removeProperty('font-size');
        const room = el.clientWidth;
        if (room > 0 && el.scrollWidth > room) {
            let size = parseFloat(getComputedStyle(el).fontSize) || 30;
            // (straight to about the right size, then down a pixel at a time for italic overhang)
            size = Math.max(MIN, Math.floor(size * room / el.scrollWidth));
            el.style.setProperty('font-size', size + 'px', 'important');
            while (size > MIN && el.scrollWidth > el.clientWidth) { size -= 1; el.style.setProperty('font-size', size + 'px', 'important'); }
        }
        busy = false;
    }
    let raf = 0;
    const soon = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(fit); };
    function init() {
        el = document.getElementById('display-phase');
        if (!el) return;
        el.style.overflow = 'hidden';
        new MutationObserver(soon).observe(el, { childList: true, characterData: true, subtree: true });
        if (typeof ResizeObserver === 'function') new ResizeObserver(soon).observe(el.parentElement || el);
        window.addEventListener('resize', soon);
        if (document.fonts && document.fonts.ready) document.fonts.ready.then(soon);
        soon();
    }
    window.lshFitPhase = fit;
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
