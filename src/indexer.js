'use strict';
// Lists the skills an agent can actually use right now. Marketplace checkouts
// and disabled plugins are skipped: suggesting those would send the agent to a
// skill that does not exist.
const fs = require('fs');
const path = require('path');
const { parse } = require('./frontmatter');
const S = require('./store');

const VERSION = 2;
const exists = (p) => fs.existsSync(p);

function dirs(p) {
  try {
    return fs.readdirSync(p, { withFileTypes: true })
      .filter((d) => !d.name.startsWith('.') && (d.isDirectory() || d.isSymbolicLink()))
      .map((d) => path.join(p, d.name));
  } catch { return []; }
}

function readSkill(file, prefix, source) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { return null; }
  const { data } = parse(text);
  const base = path.basename(file) === 'SKILL.md' ? path.basename(path.dirname(file)) : path.basename(file, '.md');
  const short = data.name || base;
  const description = [data.description, data.when_to_use].filter(Boolean).join(' ');
  if (!description) return null;
  return {
    name: prefix ? `${prefix}:${short}` : short,
    description,
    file,
    source,
    manual: data['disable-model-invocation'] === 'true',
  };
}

const skillsIn = (root, prefix, source) =>
  dirs(root).map((d) => path.join(d, 'SKILL.md')).filter(exists).map((f) => readSkill(f, prefix, source));

function commandsIn(root, prefix, source) {
  try {
    return fs.readdirSync(root).filter((f) => f.endsWith('.md')).map((f) => readSkill(path.join(root, f), prefix, source));
  } catch { return []; }
}

function repoRoots(cwd) {
  const out = [];
  const stop = path.resolve(S.userHome());
  let d = path.resolve(cwd || process.cwd());
  while (d !== stop) {
    out.push(d);
    const up = path.dirname(d);
    if (exists(path.join(d, '.git')) || up === d) break;
    d = up;
  }
  return out;
}

function enabledPlugins(cwd) {
  const on = {};
  const files = [path.join(S.claudeDir(), 'settings.json')];
  for (const r of repoRoots(cwd).reverse()) {
    files.push(path.join(r, '.claude', 'settings.json'), path.join(r, '.claude', 'settings.local.json'));
  }
  for (const f of files) Object.assign(on, S.readJson(f, {}).enabledPlugins || {});
  return on;
}

function claudePlugins(cwd) {
  const installed = S.readJson(path.join(S.claudeDir(), 'plugins', 'installed_plugins.json'), {}).plugins || {};
  const on = enabledPlugins(cwd);
  const here = repoRoots(cwd).map((r) => r.toLowerCase());
  const out = [];
  for (const [id, entries] of Object.entries(installed)) {
    if (!on[id]) continue;
    const entry = [].concat(entries).find((e) => !e.projectPath || here.includes(path.resolve(e.projectPath).toLowerCase()));
    if (entry && exists(entry.installPath)) out.push({ id, root: entry.installPath });
  }
  return out;
}

function pluginSkills({ id, root }) {
  const manifest = S.readJson(path.join(root, '.claude-plugin', 'plugin.json'), {});
  const prefix = manifest.name || id.split('@')[0];
  const found = [...skillsIn(path.join(root, 'skills'), prefix, id)];
  for (const rel of [].concat(manifest.skills || [])) {
    if (typeof rel !== 'string') continue;
    const p = path.resolve(root, rel);
    const own = path.join(p, 'SKILL.md');
    if (exists(own)) found.push(readSkill(own, prefix, id));
    else found.push(...skillsIn(p, prefix, id));
  }
  if (!found.length && exists(path.join(root, 'SKILL.md'))) found.push(readSkill(path.join(root, 'SKILL.md'), prefix, id));
  found.push(...commandsIn(path.join(root, 'commands'), prefix, id));
  return found;
}

function collect(host, cwd) {
  const roots = repoRoots(cwd);
  const h = S.userHome();
  const out = [];
  if (host === 'claude') {
    for (const r of roots) {
      out.push(...skillsIn(path.join(r, '.claude', 'skills'), '', 'project'));
      out.push(...commandsIn(path.join(r, '.claude', 'commands'), '', 'project'));
    }
    const user = path.join(S.claudeDir(), 'skills');
    out.push(...skillsIn(user, '', 'user'));
    out.push(...commandsIn(path.join(S.claudeDir(), 'commands'), '', 'user'));
    for (const account of dirs(path.join(user, 'synced'))) out.push(...skillsIn(account, 'anthropic-skills', 'claude.ai'));
    for (const p of claudePlugins(cwd)) out.push(...pluginSkills(p));
  } else {
    const own = host === 'codex' ? '.codex' : '.gemini';
    for (const r of roots) {
      out.push(...skillsIn(path.join(r, '.agents', 'skills'), '', 'project'));
      out.push(...skillsIn(path.join(r, own, 'skills'), '', 'project'));
    }
    out.push(...skillsIn(path.join(h, '.agents', 'skills'), '', 'user'));
    out.push(...skillsIn(path.join(host === 'codex' ? S.codexDir() : S.geminiDir(), 'skills'), '', 'user'));
    if (host === 'gemini') {
      for (const ext of dirs(path.join(S.geminiDir(), 'extensions'))) out.push(...skillsIn(path.join(ext, 'skills'), '', path.basename(ext)));
    }
  }
  const seen = new Set();
  return out.filter((s) => s && !seen.has(s.name) && seen.add(s.name));
}

const cacheFile = (host) => path.join(S.home(), `index-${host}.json`);

// Cheap staleness check: which settings/skill folders exist and when they changed.
function signature(host, cwd) {
  const c = S.claudeDir();
  const watch = host === 'claude'
    ? [path.join(c, 'settings.json'), path.join(c, 'plugins', 'installed_plugins.json'), path.join(c, 'skills')]
    : [path.join(S.userHome(), '.agents', 'skills'), path.join(S.codexDir(), 'skills'), path.join(S.geminiDir(), 'skills'), path.join(S.geminiDir(), 'extensions')];
  for (const r of repoRoots(cwd)) {
    watch.push(path.join(r, '.claude', 'skills'), path.join(r, '.claude', 'settings.json'), path.join(r, '.claude', 'settings.local.json'), path.join(r, '.agents', 'skills'));
  }
  return VERSION + watch.map((f) => { try { return `|${f}:${fs.statSync(f).mtimeMs}`; } catch { return ''; } }).join('');
}

function load(host, cwd, { fresh = false } = {}) {
  const sig = signature(host, cwd);
  if (!fresh) {
    const cached = S.readJson(cacheFile(host), null);
    if (cached && cached.sig === sig) return cached.skills;
  }
  const skills = collect(host, cwd);
  try { S.writeJson(cacheFile(host), { sig, skills }); } catch { /* read-only home: run uncached */ }
  return skills;
}

module.exports = { load, collect, claudePlugins, enabledPlugins, readSkill };
