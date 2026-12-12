'use strict';
// BM25-style ranking over name, trigger phrases and description, plus query expansion.
const { PHRASES, WORDS, GENERIC, STOP } = require('./lexicon');

function stem(w) {
  if (w.length <= 3 || /\d/.test(w)) return w;
  return w
    .replace(/ies$/, 'y')
    .replace(/(ss|x|ch|sh)es$/, '$1')
    .replace(/([^su])s$/, '$1')
    .replace(/(.{3,})(?:ing|ed)$/, '$1')
    .replace(/([b-df-hj-kmnp-rtv-z])\1$/, '$1')
    .replace(/(.{3,})e$/, '$1')
    .replace(/(.{3,})is(?=$)/, '$1iz');
}

const split = (text) => (text.toLowerCase().replace(/next\.js/g, 'nextjs next').match(/[\p{L}\p{M}\p{N}]+/gu) || []);
const tokens = (text) => split(text).filter((w) => !STOP.has(w) && (w.length > 1 || /[^\x00-\x7f]/.test(w))).map(stem);

const STEMMED_WORDS = new Map(Object.entries(WORDS).map(([k, v]) => [stem(k), tokens(v)]));
const GENERIC_STEMS = new Set([...GENERIC].map(stem));
const STRONG_FLOOR = 40; // Treat small catalogues as if they had this many skills, so idf stays stable.

// Only the prompt itself should route: drop code, pastes, URLs and injected blocks.
function cleanPrompt(p) {
  return p
    .replace(/<pasted_content[\s\S]*?<\/pasted_content[^>]*>/g, ' ')
    .replace(/<(system-reminder|task-notification)>[\s\S]*?<\/\1>/g, ' ')
    .replace(/```[\s\S]*?(```|$)/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/(?:[A-Za-z]:)?(?:[\\/][\w.@-]+){2,}/g, ' ')
    .slice(0, 1500);
}

// Map of term -> { w, src }. `src` is the prompt word that produced the term, so that
// one word expanding into three synonyms still counts as a single piece of evidence.
function queryTerms(prompt) {
  const text = ` ${split(cleanPrompt(prompt)).join(' ')} `;
  const q = new Map();
  const put = (t, w, src) => { if (!q.has(t) || q.get(t).w < w) q.set(t, { w, src }); };
  const own = new Set(tokens(text));
  for (const t of own) {
    put(t, 1, t);
    for (const x of STEMMED_WORDS.get(t) || []) put(x, 0.6, t);
  }
  for (const [phrase, v] of Object.entries(PHRASES)) {
    if (!text.includes(` ${phrase} `) && !text.includes(` ${phrase}s `)) continue;
    for (const x of tokens(v)) put(x, 0.9, phrase);
  }
  return { q, size: own.size };
}

function prepare(skills) {
  const docs = skills.map((s) => {
    const short = s.name.split(':').pop();
    const quoted = [...s.description.matchAll(/["“]([^"“”]{3,60})["”]/g)].map((m) => m[1]).join(' ');
    const tf = new Map();
    const add = (text, w, cap) => {
      const local = new Map();
      for (const t of tokens(text)) local.set(t, Math.min(cap, (local.get(t) || 0) + w));
      for (const [t, v] of local) tf.set(t, (tf.get(t) || 0) + v);
    };
    add(short.replace(/[-_]/g, ' '), 3, 3);
    add(quoted, 1, 2);
    const desc = tokens(s.description);
    add(s.description, 1, 2);
    const nameTerms = new Set(tokens(short.replace(/[-_]/g, ' ')));
    return { skill: s, tf, len: desc.length, nameTerms };
  });
  const df = new Map();
  for (const d of docs) for (const t of d.tf.keys()) df.set(t, (df.get(t) || 0) + 1);
  const avg = docs.reduce((n, d) => n + d.len, 0) / (docs.length || 1);
  return { docs, df, avg, n: Math.max(docs.length, STRONG_FLOOR) };
}

// One rare word buried in a long description is a coincidence. Accept a match when the
// prompt names at least half of the skill's name, or when two separate prompt words
// agree. Long prompts hit something by chance, so they need proportionally more.
function isSolid(sources, nameShare, promptSize) {
  const extra = Math.floor(promptSize / 12);
  return sources >= (nameShare >= 0.5 ? 1 : 2) + extra;
}

const K = 1.2;
const B = 0.4;

function rank(prompt, skills, { weight = () => 1 } = {}) {
  const { q, size } = queryTerms(prompt);
  if (!q.size) return [];
  const { docs, df, avg, n } = prepare(skills);
  const out = [];
  for (const d of docs) {
    let score = 0;
    let specific = 0;
    const sources = new Set();
    const named = new Set();
    const hits = [];
    for (const [t, { w, src }] of q) {
      const tf = d.tf.get(t);
      if (!tf) continue;
      const f = df.get(t);
      const idf = Math.log(1 + (n - f + 0.5) / (f + 0.5));
      const generic = GENERIC_STEMS.has(t);
      const part = w * (generic ? 0.3 : 1) * idf * ((tf * (K + 1)) / (tf + K * (1 - B + B * (d.len / avg))));
      score += part;
      if (!generic) {
        specific += part;
        sources.add(src);
      }
      if (d.nameTerms.has(t)) named.add(t);
      hits.push(t);
    }
    if (score) out.push({ name: d.skill.name, score: score * weight(d.skill.name), specific, solid: isSolid(sources.size, named.size / d.nameTerms.size, size), hits, skill: d.skill });
  }
  return out.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
}

const MIN_SPECIFIC = 3.2;
const NEAR_TOP = 0.75;

// Confident matches only. Silence costs nothing; a wrong nudge costs tokens and focus.
function pick(prompt, skills, { max = 2, weight } = {}) {
  const ranked = rank(prompt, skills, { weight }).filter((r) => r.solid && r.specific >= MIN_SPECIFIC);
  if (!ranked.length) return [];
  return ranked.filter((r) => r.score >= ranked[0].score * NEAR_TOP).slice(0, max);
}

module.exports = { rank, pick, tokens, stem, cleanPrompt };
