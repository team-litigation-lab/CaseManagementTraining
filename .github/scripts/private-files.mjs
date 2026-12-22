// Keeps files that aren't part of the site off the web (run by .github/workflows/checks.yml, or by hand:
// `node .github/scripts/private-files.mjs` from the repository root). No dependencies.
//
// Cloudflare Pages publishes the whole repository root, so anything in it is a URL unless `_redirects`
// sends it away. `node_modules/.mf/cf.json` (miniflare's cache, written by `wrangler pages dev`) holds the
// developer's location and network; it was once committed. This check fails when:
//   1. a request for one of the private paths below would be served instead of redirected by `_redirects`
//      (matched the way Pages matches: literal segments, `:name` for one segment, `*` for the rest);
//   2. any file under node_modules/ is tracked by git again.
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';

const ROOT = path.resolve(process.argv[2] || '.');
const PRIVATE = [
    '/node_modules/.mf/cf.json',
    '/node_modules/anything/package.json',
    '/wrangler.toml',
    '/README.md',
    '/.github/workflows/checks.yml',
    '/functions/_utils.js',
];

const rules = fs.readFileSync(path.join(ROOT, '_redirects'), 'utf8').split('\n')
    .map(l => l.trim()).filter(l => l && !l.startsWith('#')).map(l => l.split(/\s+/));
const toRegExp = (from) => new RegExp('^' + from.split('/').map(seg =>
    seg === '*' ? '.*' : seg.startsWith(':') ? '[^/]+' : seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('/') + '$');
// Pages uses the first rule that matches.
const ruleFor = (p) => rules.find(([from]) => toRegExp(from).test(p));

const problems = [];
for (const p of PRIVATE) {
    const r = ruleFor(p);
    if (!r) problems.push(`${p} is served as a file: add a rule for it to _redirects`);
    else if (!/^30[1278]$/.test(r[2] || '302') || r[1].startsWith(p)) problems.push(`${p} matches "${r.join(' ')}", which doesn't send it away`);
}
let tracked = [];
try { tracked = execFileSync('git', ['ls-files', '--', 'node_modules'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean); }
catch { /* not a git checkout: nothing to check */ }
for (const f of tracked) problems.push(`${f} is committed: node_modules/ is never part of the site (git rm --cached it)`);

if (problems.length) { console.error('Private files reachable:\n  ' + problems.join('\n  ')); process.exit(1); }
console.log(`OK: ${PRIVATE.length} private paths redirected by _redirects; nothing under node_modules/ is tracked.`);
