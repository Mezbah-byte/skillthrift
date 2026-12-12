'use strict';
// Local event log. Holds skill names and sizes, never prompt text or command output.
const fs = require('fs');
const path = require('path');
const S = require('./store');

const eventsFile = () => path.join(S.home(), 'events.jsonl');
const prefsFile = () => path.join(S.home(), 'learned.json');
const tok = (chars) => Math.ceil(chars / 4);

function log(event) {
  try {
    fs.mkdirSync(S.home(), { recursive: true });
    fs.appendFileSync(eventsFile(), `${JSON.stringify({ t: Date.now(), ...event })}\n`);
  } catch { /* stats must never break a session */ }
}

function read() {
  try {
    return fs.readFileSync(eventsFile(), 'utf8').split('\n').filter(Boolean)
      .map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  } catch { return []; }
}

function summary(days) {
  const since = days ? Date.now() - days * 864e5 : 0;
  const r = { prompts: 0, suggested: 0, followed: 0, trims: 0, saved: 0, spent: 0 };
  const shown = new Set();
  for (const e of read()) {
    if (e.t < since) continue;
    if (e.type === 'prompt') r.prompts++;
    if (e.type === 'suggest') { r.suggested++; r.spent += tok(e.chars); for (const s of e.skills) shown.add(`${e.session}|${s}`); }
    if (e.type === 'terse') r.spent += tok(e.chars);
    if (e.type === 'used' && shown.delete(`${e.session}|${e.skill}`)) r.followed++;
    if (e.type === 'trim') { r.trims++; r.saved += tok(e.before) - tok(e.after); }
  }
  r.net = r.saved - r.spent;
  return r;
}

function learn(skill, field) {
  const p = S.readJson(prefsFile(), {});
  p[skill] = p[skill] || { shown: 0, used: 0 };
  p[skill][field]++;
  try { S.writeJson(prefsFile(), p); } catch { /* ignore */ }
}

// Bounded nudge of at most 20% either way. Six ignored suggestions with no use mutes a skill.
function weights() {
  const p = S.readJson(prefsFile(), {});
  return (skill) => {
    const s = p[skill];
    if (!s) return 1;
    if (s.shown >= 6 && s.used === 0) return 0;
    const rate = (s.used + 1) / (Math.max(s.shown, s.used) + 2);
    return 0.8 + 0.4 * rate;
  };
}

const reset = () => { for (const f of [eventsFile(), prefsFile()]) fs.rmSync(f, { force: true }); };
module.exports = { log, summary, learn, weights, reset, tok, prefsFile };
