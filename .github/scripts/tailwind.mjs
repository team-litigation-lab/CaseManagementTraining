// tailwind.css: the page's Tailwind classes, built ahead of time (it used to be the Tailwind CDN, a 127 KB script that
// built the same CSS in every trainee's browser as the page drew, and held up the first screen while it loaded).
//
//   node .github/scripts/tailwind.mjs           checks tailwind.css is up to date (CI): fails if a class in the page or
//                                               a script has no rule in it
//   node .github/scripts/tailwind.mjs --write   rebuilds tailwind.css: run it after adding or changing Tailwind classes
//
// Same Tailwind as the CDN served (3.4.17, its default config), over the same markup: index.html and every script the
// page loads. Classes must be written out whole ('bg-red-500', never 'bg-' + color) or they aren't found.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'tailwind.css');
const VERSION = '3.4.17';
const write = process.argv.includes('--write');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tw-'));
const config = path.join(tmp, 'tailwind.config.cjs');
fs.writeFileSync(config, `module.exports = { content: ${JSON.stringify([path.join(ROOT, 'index.html'), path.join(ROOT, '*.js'), path.join(ROOT, 'js/*.js')])}, theme: { extend: {} }, plugins: [] };\n`);
const input = path.join(tmp, 'in.css');
fs.writeFileSync(input, '@tailwind base;\n@tailwind components;\n@tailwind utilities;\n');
const built = path.join(tmp, 'tailwind.css');
execFileSync('npx', ['--yes', `tailwindcss@${VERSION}`, '-c', config, '-i', input, '-o', built, '--minify'], { stdio: ['ignore', 'ignore', 'pipe'], cwd: tmp });
const css = `/* Built by .github/scripts/tailwind.mjs --write (Tailwind ${VERSION}) — don't edit by hand */\n` + fs.readFileSync(built, 'utf8').trim() + '\n';
fs.rmSync(tmp, { recursive: true, force: true });

if (write) {
    fs.writeFileSync(OUT, css);
    console.log(`Wrote tailwind.css (${Math.round(css.length / 1024)} KB).`);
} else if (!fs.existsSync(OUT) || fs.readFileSync(OUT, 'utf8') !== css) {
    console.error('tailwind.css is out of date: a Tailwind class was added or changed. Run: node .github/scripts/tailwind.mjs --write, and commit tailwind.css.');
    process.exit(1);
} else {
    console.log('tailwind.css is up to date.');
}
