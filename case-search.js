/* =========================================================
   LSH CaseWorX — CASE SEARCH: how a typed search meets a file
   ---------------------------------------------------------
   Used by the Training Library's search (training-library.js mockSearch, the header's search bar, the Call
   Simulator's lookups, the Conflict Check) and by saved cases (case-library.js savedMatches). No DOM: the
   node check .github/scripts/case-search.mjs runs it as it is.
   ========================================================= */
(function () {
    'use strict';
    const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
    // How a typed search meets a file, field by field (lshFieldsMatch, also used for saved cases in case-library.js):
    // - Words match the START of a word, and every word of the search must be in the SAME field: "Robe" finds Robert,
    //   but "Marcus Bell" no longer finds a file with the attorney Marcus Reyes and a restaurant "Bella Cucina", and
    //   "Birch Ave" no longer finds "Birchwood" and "gave". A typed word with punctuation ("010-4417", an e-mail,
    //   "LSH-2026-MVA-901379") is matched as its parts in a row.
    // - A date (m/d/yyyy, padded or not) matches only the same calendar date somewhere on the file: "2/6/2026" is
    //   02/06/2026, never 04/26/2026 (whose digits run together into "262026").
    // - Numbers also match on their digits, so a case number works however it's typed ("LSH-2026-MVA-901379",
    //   "lsh 2026 mva 901379", "MVA901379", "901379") and a phone's last digits find it. One value at a time: the digits
    //   of a whole file run together made numbers that aren't on it (a plate "RKT-4471" found a policy "KM-4471902";
    //   "9026" found "…2026 | 9…"), so a conflict check on someone with no file here came back with files. A number
    //   typed with letters matches a value with those letters.
    const DATE_RE = /(^|[^\d/])(\d{1,2})\/(\d{1,2})\/(\d{4})(?![\d/])/g;
    const dateKeys = (s) => { const out = []; String(s || '').replace(DATE_RE, (m, p, mo, d, y) => { out.push(`${+mo}/${+d}/${y}`); return m; }); return out; };
    const wordLine = (s) => ' ' + String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
    const alnumOf = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    // fields: the file's values, one string each (a cached list may be passed in its prepared form)
    const prepFields = (fields) => fields.filter(Boolean).map(f => ({ w: wordLine(f), d: String(f).replace(/\D/g, ''), a: alnumOf(f), dates: dateKeys(f) }));
    function fieldsMatch(prepared, query) {
        const q = norm(query); if (!q) return true;
        const want = dateKeys(q);
        const rest = q.replace(DATE_RE, '$1 ').replace(/\s+/g, ' ').trim();
        if (want.length && !want.every(k => prepared.some(f => f.dates.includes(k)))) return false;
        const toks = rest.split(' ').map(t => wordLine(t).trim()).filter(Boolean);
        if (!toks.length) return !!want.length;
        if (prepared.some(f => toks.every(t => f.w.includes(' ' + t)))) return true;
        if (want.length) return false;
        const digits = rest.replace(/\D/g, ''); if (digits.length < 4) return false;
        const withLetters = /[a-z]/.test(rest) ? alnumOf(rest) : '';
        return prepared.some(f => withLetters ? f.a.includes(withLetters) : f.d.includes(digits));
    }
    const API = { prepFields, fieldsMatch, dateKeys, matches: (fields, query) => fieldsMatch(prepFields(fields), query) };
    if (typeof window !== 'undefined') { window.LSHCaseSearch = API; window.lshFieldsMatch = API.matches; }
    if (typeof module !== 'undefined' && module.exports) module.exports = API;
})();
