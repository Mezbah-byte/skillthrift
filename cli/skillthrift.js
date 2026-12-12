#!/usr/bin/env node
'use strict';
const path = require('path');
const src = (m) => require(path.join(__dirname, '..', 'src', m));
const S = src('store');

const HELP = `skillthrift <command>

  route "<task>"              Show which installed skills match, and why
  list                        List skills the agent can use
  find <keywords>             Search the skills.sh registry (sends the keywords)
  inspect <owner/repo/skill>  Download to quarantine, scan, print a digest
  add <owner/repo/skill> --digest <id> [--to claude|codex|gemini] [--accept-risk]
  doctor [--days 90]          Cost of installed skills, unused and overlapping ones
  stats [--days 30]           Tokens saved and spent (estimates)
  mode [off|lite|full|ultra]  Reply style
  set <key> <value>           router, learning, maxSuggestions, trim.claude, trim.codex, trim.gemini, trimMinChars
  prompt [lite|full|ultra]    Print the style text to paste into ChatGPT or Gemini on the web
  reset                       Forget stats and learned preferences

  --host claude|codex|gemini  Which agent's skills to look at (default claude)`;

const argv = process.argv.slice(2);
const opt = {};
const pos = [];
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--accept-risk') opt.acceptRisk = true;
  else if (/^--(digest|to|host|days)$/.test(argv[i])) opt[argv[i].slice(2)] = argv[++i];
  else pos.push(argv[i]);
}
const [cmd, ...rest] = pos;
const host = opt.host || 'claude';
const print = (s) => console.log(s);

const commands = {
  route() {
    const skills = src('indexer').load(host, process.cwd(), { fresh: true }).filter((s) => !s.manual);
    const m = src('matcher');
    const weight = src('stats').weights();
    const chosen = new Set(m.pick(rest.join(' '), skills, { max: S.config().maxSuggestions, weight }).map((r) => r.name));
    for (const r of m.rank(rest.join(' '), skills, { weight }).slice(0, 5)) print(`${chosen.has(r.name) ? '*' : ' '} ${r.score.toFixed(1).padStart(5)}  ${r.name}  (${r.hits.join(', ')})`);
    print(chosen.size ? '* would be suggested' : 'No confident match, so nothing would be suggested.');
  },
  list() { for (const s of src('indexer').collect(host, process.cwd())) print(`${s.name}${s.manual ? '  (manual only)' : ''}  [${s.source}]`); },
  async find() {
    if (!rest.length) throw new Error('Give some keywords');
    const r = await src('finder').find(rest.join(' '));
    print(r.length ? r.map((s) => `${s.ref}  ${s.installs} installs`).join('\n') : 'Nothing found.');
    if (r.length) print('\nInstall counts are not a safety signal. Next: skillthrift inspect <owner/repo/skill>');
  },
  async inspect() {
    const r = await src('finder').inspect(rest[0]);
    print(`${r.ref} @ ${r.commit.slice(0, 10)}`);
    print(`${r.files.length} file(s): ${r.files.map((f) => f.path).join(', ')}`);
    print(r.findings.length ? r.findings.map((f) => `[${f.level}] ${f.file}${f.line ? `:${f.line}` : ''}  ${f.why}`).join('\n') : 'No known risky patterns. This is a pattern check, not a guarantee.');
    print(`Read it here before installing: ${r.dir}`);
    print(`Digest: ${r.digest}`);
  },
  add() { print(`Installed to ${src('finder').add(rest[0], opt.digest, { host: opt.to || host, acceptRisk: opt.acceptRisk })}`); },
  doctor() {
    const r = src('doctor').report(host, process.cwd(), Number(opt.days) || 90);
    print(`${r.total} skills. Names and descriptions come to about ${r.tokens} tokens if the agent lists them in full (it may shorten them).\n`);
    for (const g of r.sources) print(`${String(g.tokens).padStart(6)} tok  ${String(g.skills).padStart(3)} skills  ${r.tracked ? `${String(g.used).padStart(3)} uses  ` : ''}${g.source}`);
    const idle = r.sources.filter((g) => r.tracked && !g.used && g.source.includes('@') && !g.source.startsWith('skillthrift@'));
    if (idle.length) print(`\nNot used in ${r.days} days. Skill use only: a plugin may still be working through hooks or agents.\n${idle.map((g) => `  claude plugin disable ${g.source}`).join('\n')}`);
    if (r.overlaps.length) print(`\nOverlapping skills:\n${r.overlaps.map((o) => `  ${o.join('  <->  ')}`).join('\n')}`);
  },
  stats() {
    const days = Number(opt.days) || 30;
    const r = src('stats').summary(days);
    print(`Last ${days} days (estimates, 4 characters = 1 token)`);
    print(`Output trimmed:    ${r.trims} times, ${r.saved} tokens kept out of context`);
    print(`Skill suggestions: ${r.suggested} in ${r.prompts} prompts, ${r.followed} followed`);
    print(`skillthrift's own cost: ${r.spent} tokens`);
    print(`Net: ${r.net} tokens`);
    print('Reply style savings are not counted, because there is no way to know how long the reply would have been.');
  },
  mode() {
    const { LEVELS, otherActive } = src('terse');
    if (rest[0]) {
      if (!LEVELS.includes(rest[0])) throw new Error(`Choose one of: ${LEVELS.join(', ')}`);
      S.setConfig('terse', rest[0]);
    }
    print(`Reply style: ${S.config().terse}${rest[0] ? ' (from the next session)' : ''}`);
    if (otherActive(process.cwd())) print('caveman is enabled, so skillthrift leaves reply style to it in Claude Code.');
  },
  set() {
    const [key, value] = rest;
    const [a, b] = String(key).split('.');
    const now = b ? (S.DEFAULTS[a] || {})[b] : S.DEFAULTS[a];
    if (now === undefined || typeof now === 'object' || a === 'terse') throw new Error('Unknown setting');
    const v = typeof now === 'boolean' ? { true: true, on: true, false: false, off: false }[value] : Number.isInteger(Number(value)) && Number(value) > 0 ? Number(value) : undefined;
    if (v === undefined) throw new Error(`Bad value for ${key}`);
    S.setConfig(key, v);
    print(`${key} = ${v}`);
  },
  prompt() {
    const level = rest[0] || 'full';
    const { LEVELS, rules } = src('terse');
    if (level === 'off' || !LEVELS.includes(level)) throw new Error('Choose lite, full or ultra');
    print(rules(level).replace(/^skillthrift reply style \(\w+\): l/, 'L'));
  },
  reset() { src('stats').reset(); print('Stats and learned preferences cleared.'); },
};

(async () => {
  if (!cmd || cmd === 'help' || cmd === '--help') return print(HELP);
  if (!Object.hasOwn(commands, cmd)) throw new Error(`Unknown command: ${cmd}\n\n${HELP}`);
  await commands[cmd]();
})().catch((e) => { console.error(e.message); process.exitCode = 1; });
