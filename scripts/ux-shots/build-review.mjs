#!/usr/bin/env node
/**
 * Builds one HTML page to review the dashboard redesign: every page before and after, in
 * English and Arabic, dark and light, side by side, plus the recorded journeys.
 *
 *   node scripts/ux-shots/build-review.mjs <out-dir> [--before dir] [--after dir]
 *        [--journey dir] [--notes file.md] [--title text]
 *        [--before-label text] [--after-label text]
 *
 * Images and videos are copied next to index.html (relative links, nothing remote), so the
 * folder can be opened from disk or published as it is. Synthetic demo data only.
 */
import fs from 'node:fs/promises';
import path from 'node:path';

const argv = process.argv.slice(2);
const out = path.resolve(argv[0] ?? 'scripts/ux-shots/.out/review');
const opt = (name, def) => {
  const i = argv.indexOf(`--${name}`);
  return i > 0 ? argv[i + 1] : def;
};
const dirs = {
  before: path.resolve(opt('before', 'scripts/ux-shots/.out/before')),
  after: path.resolve(opt('after', 'scripts/ux-shots/.out/after')),
  journey: path.resolve(opt('journey', 'scripts/ux-shots/.out/journey')),
};
const notesFile = opt('notes', null);
const title = opt('title', 'Dashboard redesign — visual review');
const beforeLabel = opt('before-label', '0.4.0-beta.2');
const afterLabel = opt('after-label', 'redesign');

const PAGES = [
  ['overview', 'Overview'],
  ['scan', 'Scan'],
  ['explorer', 'Explorer'],
  ['projects', 'Projects'],
  ['media', 'Media & files'],
  ['applications', 'Applications'],
  ['duplicates', 'Duplicates'],
  ['cleanup', 'Cleanup'],
  ['history', 'History'],
  ['settings', 'Settings'],
];
const list = async (d) => {
  try {
    return (await fs.readdir(d)).sort();
  } catch {
    return [];
  }
};
const esc = (s) =>
  String(s).replace(
    /[&<>"]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c],
  );

await fs.mkdir(out, { recursive: true });
const copy = async (from, sub) => {
  const files = (await list(from)).filter((f) => /\.(png|webm)$/.test(f));
  await fs.mkdir(path.join(out, sub), { recursive: true });
  for (const f of files) await fs.copyFile(path.join(from, f), path.join(out, sub, f));
  return files;
};
const before = await copy(dirs.before, 'before');
const after = await copy(dirs.after, 'after');
const journey = await copy(dirs.journey, 'journey');

const find = (files, page, variant) => {
  const f = files.find((x) => new RegExp(`^\\d+-${page}-${variant}\\.png$`).test(x));
  return f ?? null;
};

const variants = ['en-dark', 'en-light', 'ar-dark', 'ar-light'];
let sections = '';
for (const [id, label] of PAGES) {
  let rows = '';
  for (const v of variants) {
    const b = find(before, id, v);
    const a = find(after, id, v);
    if (!a && !b) continue;
    const img = (dir, f) =>
      f
        ? `<a href="${dir}/${esc(f)}" target="_blank"><img loading="lazy" src="${dir}/${esc(f)}" alt="${esc(`${label} ${dir} ${v}`)}"></a>`
        : '<div class="missing">not captured</div>';
    rows += `<div class="row" data-variant="${v}"><h3>${label} · ${v.replace('-', ' · ')}</h3><div class="pair"><figure><figcaption>Before (${beforeLabel})</figcaption>${img('before', b)}</figure><figure><figcaption>After (${afterLabel})</figcaption>${img('after', a)}</figure></div></div>`;
  }
  const full = find(after, id, 'en-dark-full');
  if (full)
    rows += `<details class="full"><summary>Full-length page (after, English, dark)</summary><img loading="lazy" src="after/${esc(full)}" alt="${esc(label)} full page"></details>`;
  sections += `<section id="${id}"><h2>${label}</h2>${rows}</section>`;
}

const steps = [
  ...new Set(
    journey
      .filter((f) => f.endsWith('.png'))
      .map((f) => f.replace(/-(en|ar)-(dark|light)\.png$/, '')),
  ),
];
let journeyHtml = '';
for (const v of variants) {
  const vid = journey.find((f) => f === `journey-${v}.webm`);
  const shots = steps
    .map((s) => journey.find((f) => f === `${s}-${v}.png`))
    .filter(Boolean)
    .map(
      (f) =>
        `<figure><a href="journey/${esc(f)}" target="_blank"><img loading="lazy" src="journey/${esc(f)}" alt="${esc(f)}"></a><figcaption>${esc(f.replace(/^\d+-/, '').replace(/-(en|ar)-(dark|light)\.png$/, ''))}</figcaption></figure>`,
    )
    .join('');
  if (!vid && !shots) continue;
  journeyHtml += `<div class="row" data-variant="${v}"><h3>Journey · ${v.replace('-', ' · ')}</h3>${vid ? `<video controls preload="metadata" src="journey/${esc(vid)}"></video>` : ''}<div class="strip">${shots}</div></div>`;
}

const notes = notesFile ? await fs.readFile(notesFile, 'utf8').catch(() => '') : '';
const notesHtml = notes
  ? `<section id="notes"><h2>Notes</h2><pre>${esc(notes)}</pre></section>`
  : '';

const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="claude:search" content="Before and after screenshots of every page of the Developer Storage Analyzer dashboard redesign, in English and Arabic, dark and light themes, side by side, with recordings of the full user journey on synthetic demo data. A visual review board for a UI redesign.">
<style>
:root{color-scheme:dark;--bg:#0a0f1a;--card:#121a29;--ink:#e8edf5;--muted:#9aa6b8;--line:#223048;--acc:#3b8cf0}
*{box-sizing:border-box}body{margin:0;font:14px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;background:var(--bg);color:var(--ink)}
header{position:sticky;top:0;z-index:2;background:rgba(10,15,26,.92);backdrop-filter:blur(8px);border-bottom:1px solid var(--line);padding:12px 20px;display:flex;flex-wrap:wrap;gap:12px;align-items:center}
header h1{font-size:16px;margin:0 12px 0 0}nav a{color:var(--muted);text-decoration:none;margin-right:10px;font-size:13px}nav a:hover{color:var(--ink)}
.filters{margin-left:auto;display:flex;gap:6px}.filters button{background:var(--card);color:var(--ink);border:1px solid var(--line);border-radius:999px;padding:4px 12px;cursor:pointer;font-size:12px}
.filters button[aria-pressed=true]{background:var(--acc);border-color:var(--acc)}
main{padding:20px;max-width:1800px;margin:0 auto}section{margin-bottom:40px}h2{font-size:20px;border-bottom:1px solid var(--line);padding-bottom:6px}
h3{font-size:13px;color:var(--muted);font-weight:600;margin:16px 0 8px}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:12px}figure{margin:0;background:var(--card);border:1px solid var(--line);border-radius:10px;padding:8px}
figcaption{font-size:12px;color:var(--muted);margin-bottom:6px}img{width:100%;display:block;border-radius:6px}
.missing{padding:40px;text-align:center;color:var(--muted)}details.full{margin-top:10px}details.full img{max-width:900px}
summary{cursor:pointer;color:var(--acc)}video{width:100%;max-width:1100px;border-radius:10px;border:1px solid var(--line)}
.strip{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:8px;margin-top:10px}
pre{white-space:pre-wrap;background:var(--card);border:1px solid var(--line);border-radius:10px;padding:14px}
.hide{display:none}
</style></head><body>
<header><h1>${esc(title)}</h1><nav>${PAGES.map(([id, l]) => `<a href="#${id}">${l}</a>`).join('')}<a href="#journey">Journey</a>${notes ? '<a href="#notes">Notes</a>' : ''}</nav>
<div class="filters" role="group" aria-label="Variant">${['all', ...variants].map((v) => `<button type="button" data-v="${v}" aria-pressed="${v === 'en-dark'}">${v}</button>`).join('')}</div></header>
<main>${notesHtml}${sections}<section id="journey"><h2>Full user journey (synthetic data)</h2>${journeyHtml || '<p>No journey recorded.</p>'}</section></main>
<script>
const bs=[...document.querySelectorAll('.filters button')];
function show(v){bs.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.v===v)));document.querySelectorAll('.row').forEach(r=>r.classList.toggle('hide',v!=='all'&&r.dataset.variant!==v));}
bs.forEach(b=>b.addEventListener('click',()=>show(b.dataset.v)));show('en-dark');
</script></body></html>`;
await fs.writeFile(path.join(out, 'index.html'), html);
console.log(
  `Review page: ${path.join(out, 'index.html')} (${before.length} before, ${after.length} after, ${journey.length} journey files)`,
);
