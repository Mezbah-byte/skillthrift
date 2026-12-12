'use strict';
// node scripts/eval.js [dev|holdout|local] [-v]
const fs = require('fs');
const path = require('path');
const { rank, pick } = require('../src/matcher');
const args = process.argv.slice(2);
const verbose = args.includes('-v');
const sets = args.filter((a) => a !== '-v');
const read = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'eval', f), 'utf8'));
for (const set of sets.length ? sets : ['dev', 'holdout']) {
  const skills = set === 'local' ? require('../src/indexer').collect('claude', process.cwd()).filter((s) => !s.manual) : read('catalog.json');
  let pos = 0, top1 = 0, top3 = 0, shown = 0, neg = 0, quiet = 0;
  for (const [prompt, want] of read(`${set}.json`)) {
    const picks = pick(prompt, skills).map((r) => r.name);
    if (!want.length) {
      neg++;
      if (!picks.length) quiet++;
      else if (verbose) console.log(`  noisy  "${prompt}" -> ${picks}`);
      continue;
    }
    pos++;
    const names = rank(prompt, skills).slice(0, 3).map((r) => r.name);
    const ok = picks.some((n) => want.includes(n));
    if (want.includes(names[0])) top1++;
    if (names.some((n) => want.includes(n))) top3++;
    if (ok) shown++;
    else if (verbose) console.log(`  miss   "${prompt}" want ${want} | shown ${picks} | top3 ${names}`);
  }
  const pc = (a, b) => `${a}/${b} (${Math.round((100 * a) / b)}%)`;
  console.log(`${set}: skills ${skills.length} | top-1 ${pc(top1, pos)} | top-3 ${pc(top3, pos)} | suggested correctly ${pc(shown, pos)} | stayed quiet ${pc(quiet, neg)}`);
}
