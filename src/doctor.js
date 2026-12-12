'use strict';
// What do installed skills cost, and which are never used? Reports only, changes nothing.
const fs = require('fs');
const path = require('path');
const S = require('./store');
const { collect } = require('./indexer');
const { tokens } = require('./matcher');
const { tok } = require('./stats');

// Counts Skill calls in Claude Code transcripts. Reads skill names, nothing else.
function usage(days) {
  const counts = {};
  const root = path.join(S.claudeDir(), 'projects');
  const since = Date.now() - days * 864e5;
  const walk = (d) => {
    let list = [];
    try { list = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of list) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { walk(p); continue; }
      if (!e.name.endsWith('.jsonl') || fs.statSync(p).mtimeMs < since) continue;
      for (const line of fs.readFileSync(p, 'utf8').split('\n')) {
        if (line.includes('<command-name>')) {
          try {
            const j = JSON.parse(line);
            const c = j.type === 'user' && !j.isMeta && !j.toolUseResult && j.message.content;
            const typed = typeof c === 'string' && c.length < 1e5 && /^\s*(?:<command-message>[^<]*<\/command-message>\s*)?<command-name>\/?([\w:.-]+)<\/command-name>/.exec(c);
            if (typed) counts[typed[1]] = (counts[typed[1]] || 0) + 1;
          } catch { /* partial line */ }
        }
        if (!line.includes('"name":"Skill"')) continue;
        try {
          for (const b of JSON.parse(line).message.content) if (b.name === 'Skill' && b.input && b.input.skill) counts[b.input.skill] = (counts[b.input.skill] || 0) + 1;
        } catch { /* partial line */ }
      }
    }
  };
  walk(root);
  return counts;
}

function similarity(a, b) {
  let n = 0;
  for (const t of a) if (b.has(t)) n++;
  return n / (a.size + b.size - n || 1);
}

function report(host, cwd, days = 90) {
  const skills = collect(host, cwd);
  const used = host === 'claude' ? usage(days) : null;
  const sources = {};
  for (const s of skills) {
    const g = sources[s.source] = sources[s.source] || { source: s.source, skills: 0, tokens: 0, used: 0 };
    g.skills++;
    if (!s.manual) g.tokens += tok(s.name.length + s.description.length + 4);
    if (used) g.used += used[s.name] || 0;
  }
  const auto = skills.filter((s) => !s.manual).map((s) => ({ s, set: new Set(tokens(`${s.name.split(':').pop()} ${s.description}`)) }));
  const overlaps = [];
  for (let i = 0; i < auto.length; i++) {
    for (let j = i + 1; j < auto.length; j++) {
      const same = auto[i].s.name.split(':').pop() === auto[j].s.name.split(':').pop();
      if (same || similarity(auto[i].set, auto[j].set) > 0.6) overlaps.push([auto[i].s.name, auto[j].s.name]);
    }
  }
  return { total: skills.length, tokens: Object.values(sources).reduce((n, g) => n + g.tokens, 0), sources: Object.values(sources).sort((a, b) => b.tokens - a.tokens), overlaps, tracked: !!used, days };
}

module.exports = { report, usage };
