'use strict';
// Reads the few YAML frontmatter fields skills use: plain, quoted and block scalars.
function parse(text) {
  const m = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
  if (!m) return { data: {}, body: text };
  const data = {};
  const lines = m[1].split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const kv = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(lines[i]);
    if (!kv) continue;
    let value = kv[2].trim();
    const more = [];
    while (i + 1 < lines.length && (/^\s+\S/.test(lines[i + 1]) || (lines[i + 1].trim() === '' && i + 2 < lines.length && /^\s/.test(lines[i + 2])))) {
      more.push(lines[++i].trim());
    }
    if (/^[>|][+-]?\d?$/.test(value)) value = '';
    value = [value, ...more].filter(Boolean).join(' ');
    const q = /^"([\s\S]*)"$|^'([\s\S]*)'$/.exec(value);
    if (q) value = q[1] !== undefined ? q[1].replace(/\\(["\\])/g, '$1') : q[2].replace(/''/g, "'");
    data[kv[1]] = value;
  }
  return { data, body: text.slice(m[0].length) };
}
module.exports = { parse };
