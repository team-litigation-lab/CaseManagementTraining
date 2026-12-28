// How a typed search meets a file (case-search.js), without a browser: the Training Library's search, the header's
// search bar and the Conflict Check (training-library.js mockSearch) and saved cases (case-library.js savedMatches).
// Fails when:
//   - a word matches the middle of a word ("Marcus Bell" finding "Bella Cucina", "Birch Ave" finding "gave"), or the
//     words of a search match in different fields of a file (the attorney Marcus Reyes and the restaurant Bella Cucina);
//   - a typed date (m/d/yyyy, padded or not) matches anything but the same calendar date ("2/6/2026" finding 04/26/2026,
//     whose digits run together into "262026");
//   - what worked before stops working: a word's start ("Robe" finds Robert), a name either way round, a phone's last
//     digits, a case number however it's typed, a plate or claim number one value at a time (PR #220), and a padded or
//     unpadded date finding its own date.
// Then the same three searches on the real Training Library (mock-cases.js) through training-library.js's fields.
// Usage: node .github/scripts/case-search.mjs   (from the repository root; no dependencies)
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { createRequire } from 'module';

const ROOT = path.resolve(process.argv[2] || '.');
const require = createRequire(import.meta.url);
const S = require(path.join(ROOT, 'case-search.js'));
const problems = [];
const bad = (m) => problems.push(m);

// a file like MC-09 (fields one value each, as training-library.js searchText lists them)
const FILE = ['MC-09', 'LSH-2025-SNF-900593', 'Robert Okafor', '(555) 010-4417', '04/26/2026', '17 Birchwood Lane, Riverton, GA 30311',
    'Atty. Marcus Reyes', 'Slipped on a wet floor at Bella Cucina; the manager gave a statement.', 'Bella Cucina LLC', 'ARC-25-30551', 'RKT-4479', 'KM-4471902'];
const want = (q, expect, why) => { const got = S.matches(FILE, q); if (got !== expect) bad(`"${q}" ${expect ? 'should' : 'should not'} match the file: ${why}`); };
// the crawl's three
want('Marcus Bell', false, '"Bell" is only inside "Bella", and "Marcus" is in another field (the attorney)');
want('Birch Ave', false, '"Birch" is only the start of "Birchwood" and "ave" only inside "gave"');
want('2/6/2026', false, 'the file\'s date is 04/26/2026, not 02/06/2026');
want('02/06/2026', false, 'the file\'s date is 04/26/2026');
// what still works
want('Robe', true, 'a word\'s start finds Robert');
want('robert okafor', true, 'the client\'s name');
want('Okafor Robert', true, 'the name the other way round');
want('Bella', true, 'a whole word');
want('bella cucina', true, 'two words in one field');
want('4/26/2026', true, 'an unpadded date finds its padded date');
want('04/26/2026', true, 'the date as written');
want('04/26/2026 robert', true, 'a date and a name');
want('04/26/2026 marcus bell', false, 'a date doesn\'t let the words match across fields');
want('010-4417', true, 'a phone as typed');
want('4417', true, 'a phone\'s last four digits');
want('04417', true, 'a phone\'s last digits (on its digits)');
want('LSH-2025-SNF-900593', true, 'the case number');
want('lsh 2025 snf 900593', true, 'the case number with spaces');
want('SNF900593', true, 'the case number run together');
want('900593', true, 'the case number\'s digits');
want('900594', false, 'a number one digit off');
want('ARC-25-30551', true, 'the claim number');
want('RKT-4471', false, 'a plate RKT-4471 is not KM-4471902 (one value at a time, letters must match)');
want('Marcus Reyes', true, 'the attorney');
for (const [q, k] of [['2/6/2026', '2/6/2026'], ['02/06/2026', '2/6/2026'], ['DOL 2/06/2026 and 12/1/1995', '2/6/2026,12/1/1995']])
    if (S.dateKeys(q).join() !== k) bad(`dateKeys("${q}") is ${S.dateKeys(q).join()}, should be ${k}`);

// the real Training Library, through training-library.js (a page without a DOM is enough for its search)
{
    const noop = () => {};
    const el = () => new Proxy(function () {}, { get: (t, k) => (k === 'style' ? {} : el()), apply: () => el(), set: () => true });
    const window = { addEventListener: noop };
    const ctx = { window, document: el(), console: { log: noop, warn: noop, error: noop }, setTimeout, clearTimeout, setInterval: noop,
        localStorage: { getItem: () => null, setItem: noop }, sessionStorage: { getItem: () => null, setItem: noop }, location: { search: '' }, navigator: {},
        URLSearchParams, MutationObserver: function () { return { observe: noop }; } };
    vm.createContext(ctx);
    for (const f of ['mock-cases.js', 'case-search.js']) { vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx); Object.assign(ctx, window); }
    try { vm.runInContext(fs.readFileSync(path.join(ROOT, 'training-library.js'), 'utf8'), ctx); } catch (e) { /* the DOM parts past the search may fail here */ }
    const search = window.mockSearch;
    if (typeof search !== 'function') bad('training-library.js did not set up mockSearch; update case-search.mjs');
    else {
        const ids = (q) => search(q).map(c => c.id);
        const expect = (q, list, why) => { const got = ids(q); if (got.join() !== list.join()) bad(`the Training Library search "${q}" finds ${got.join(', ') || 'nothing'}; should be ${list.join(', ') || 'nothing'} (${why})`); };
        expect('Marcus Bell', ['MC-65'], 'MC-65\'s insured is Marcus Bell; MC-09 has only an Atty. Marcus Reyes and Bella Cucina');
        expect('Birch Ave', [], 'no file has a Birch Ave; "Birchwood" and "gave" are not it');
        expect('2/6/2026', [], 'no file has 02/06/2026, John Doe\'s date of loss; 04/26/2026 is not it');
        expect('4/26/2026', ['MC-81'], 'the date, unpadded, still finds its file');
        expect('Robe', ['MC-04', 'MC-71'], 'a word\'s start still finds the Roberts');
        expect('Darius Thackeray', ['MC-53'], 'a client by name');
        expect('07/28/2026', ['MC-22'], 'a date of loss');
        const c01 = (window.MOCK_CASES || []).find(c => c.id === 'MC-01');
        if (c01 && !ids(c01.client.phone.slice(-4)).includes('MC-01')) bad('a phone\'s last four digits no longer find MC-01');
        if (c01 && !ids(c01.caseNumber.slice(-6)).includes('MC-01')) bad('a case number\'s digits no longer find MC-01');
    }
}

console.log('Checked the case search (case-search.js) and the Training Library\'s search.');
if (problems.length) { console.log(`\n${problems.length} problem(s):\n`); problems.forEach((p, i) => console.log(`${i + 1}. ${p}`)); process.exit(1); }
console.log('All good.');
