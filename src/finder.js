'use strict';
// Registry search and install. Nothing here runs from a hook: the network is only
// used when someone asks for it, and install needs the digest that `inspect` printed.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const S = require('./store');
const { scan } = require('./scan');
const { parse } = require('./frontmatter');

const MAX_FILES = 80;
const MAX_BYTES = 3e6;
const SAFE = /^[\w.-]+$/;

// Registry text is written by strangers, so only plain ids and numbers are passed on.
async function find(query, limit = 8) {
  const res = await fetch(`https://skills.sh/api/search?q=${encodeURIComponent(query.slice(0, 100))}&limit=${limit}`, {
    headers: { 'user-agent': 'skillthrift' }, signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`skills.sh answered ${res.status}`);
  const j = await res.json();
  return (j.skills || []).map((s) => ({ ref: `${s.source}/${s.skillId}`, installs: Number(s.installs) || 0 }))
    .filter((s) => s.ref.split('/').length === 3 && s.ref.split('/').every((p) => SAFE.test(p)))
    .slice(0, limit);
}

function parseRef(ref) {
  const m = /^(?:https:\/\/github\.com\/)?([\w.-]+)\/([\w.-]+)\/([\w.-]+)$/.exec(ref || '');
  if (!m || m.slice(1).some((p) => /^\.+$/.test(p))) throw new Error('Expected owner/repo/skill');
  return { owner: m[1], repo: m[2], skill: m[3] };
}

// Plain git, so there is no API rate limit. Nothing is checked out: files are read
// as blobs, so repository hooks, filters and symlinks never take effect.
function git(args, cwd) {
  const r = spawnSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'protocol.allow=never', '-c', 'protocol.https.allow=always', ...args], {
    cwd, maxBuffer: 64e6, timeout: 120000, windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' },
  });
  if (r.error) throw new Error(r.error.code === 'ENOENT' ? 'git is required for this command' : `git: ${r.error.message}`);
  if (r.status) throw new Error(`git: ${String(r.stderr).trim().split('\n').pop()}`);
  return r.stdout;
}

function download(ref) {
  const { owner, repo, skill } = parseRef(ref);
  fs.mkdirSync(S.home(), { recursive: true });
  const tmp = fs.mkdtempSync(path.join(S.home(), 'fetch-'));
  try {
    git(['clone', '-q', '--depth', '1', '--no-checkout', '--filter=blob:none', `https://github.com/${owner}/${repo}`, tmp]);
    const commit = String(git(['rev-parse', 'HEAD'], tmp)).trim();
    const tree = String(git(['ls-tree', '-r', '-z', 'HEAD'], tmp)).split('\0').filter(Boolean).map((l) => {
      const [, mode, type, sha, p] = /^(\d+) (\w+) ([0-9a-f]+)\t([\s\S]+)$/.exec(l);
      return { mode, type, sha, path: p };
    });
    const blob = (t) => git(['cat-file', 'blob', t.sha], tmp);
    const skillFiles = tree.filter((t) => t.type === 'blob' && /(^|\/)SKILL\.md$/.test(t.path));
    const entry = skillFiles.find((t) => path.posix.basename(path.posix.dirname(t.path)) === skill)
      || skillFiles.slice(0, 40).find((t) => parse(blob(t).toString('utf8')).data.name === skill);
    if (!entry) throw new Error(`No skill named ${skill} in ${owner}/${repo}`);
    const dir = path.posix.dirname(entry.path);
    const prefix = dir === '.' ? '' : `${dir}/`;
    // A SKILL.md at the repo root would otherwise pull in the entire repository.
    const inside = tree.filter((t) => (prefix ? t.path.startsWith(prefix) : t.path === 'SKILL.md'));
    if (inside.some((t) => t.mode === '120000' || t.type !== 'blob')) throw new Error('Skill contains links to other locations; not supported');
    if (inside.length > MAX_FILES) throw new Error(`Skill has ${inside.length} files (limit ${MAX_FILES})`);
    const files = [];
    let bytes = 0;
    for (const t of inside) {
      const rel = t.path.slice(prefix.length);
      if (rel.split('/').some((p) => p === '..' || p === '') || /[\\:\x00-\x1f]/.test(rel)) throw new Error('Unsafe file name in skill');
      const data = blob(t);
      if ((bytes += data.length) > MAX_BYTES) throw new Error('Skill is larger than 3 MB');
      files.push({ path: rel, data });
    }
    return { ref: `${owner}/${repo}/${skill}`, skill, commit, files };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 });
  }
}

function digest(files) {
  const h = crypto.createHash('sha256');
  for (const f of [...files].sort((a, b) => (a.path < b.path ? -1 : 1))) h.update(`${f.path}\0${f.data.length}\0`).update(f.data);
  return h.digest('hex').slice(0, 16);
}

const pendingDir = (d) => path.join(S.home(), 'pending', d);

async function inspect(ref) {
  const got = download(ref);
  const id = digest(got.files);
  const dir = pendingDir(id);
  fs.rmSync(dir, { recursive: true, force: true });
  for (const f of got.files) {
    const p = path.join(dir, 'files', f.path);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, f.data);
  }
  S.writeJson(path.join(dir, 'meta.json'), { ref: got.ref, skill: got.skill, commit: got.commit, files: got.files.map((f) => f.path) });
  return { ...got, digest: id, dir: path.join(dir, 'files'), findings: scan(got.files) };
}

const target = (host) => ({
  claude: path.join(S.claudeDir(), 'skills'),
  codex: path.join(S.userHome(), '.agents', 'skills'),
  gemini: path.join(S.userHome(), '.agents', 'skills'),
}[host]);

// Installs exactly the bytes that were inspected; a changed file changes the digest.
function add(ref, id, { host = 'claude', acceptRisk = false } = {}) {
  if (!/^[0-9a-f]{16}$/.test(id || '')) throw new Error('Run `skillthrift inspect` first, then pass the digest it prints with --digest');
  const { owner, repo, skill } = parseRef(ref);
  const meta = S.readJson(path.join(pendingDir(id), 'meta.json'), null);
  if (!meta || meta.ref !== `${owner}/${repo}/${skill}`) throw new Error('That digest does not belong to this skill. Inspect it again');
  const files = meta.files.map((p) => ({ path: p, data: fs.readFileSync(path.join(pendingDir(id), 'files', p)) }));
  if (digest(files) !== id) throw new Error('Files changed since they were inspected. Inspect again');
  const high = scan(files).filter((f) => f.level === 'high');
  if (high.length && !acceptRisk) throw new Error(`Blocked: ${high.length} high-risk finding(s). A person can override with --accept-risk`);
  if (!target(host)) throw new Error('--to must be claude, codex or gemini');
  const dest = path.join(target(host), skill);
  if (fs.existsSync(dest)) throw new Error(`${dest} already exists. Remove it first`);
  for (const f of files) {
    const p = path.join(dest, f.path);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, f.data);
  }
  S.writeJson(path.join(dest, '.skillthrift.json'), { ref: meta.ref, commit: meta.commit, digest: id });
  fs.rmSync(pendingDir(id), { recursive: true, force: true });
  return dest;
}

module.exports = { find, inspect, add, digest, parseRef, pendingDir };
