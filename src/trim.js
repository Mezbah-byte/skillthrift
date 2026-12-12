'use strict';
// Shortens noisy build, test and install output. Anything that reads content
// (cat, git diff, grep, ls...) is left alone, because there the output is the point.
const NOISY = /^(?:(?:npm|pnpm|yarn|bun)\s+(?:(?:run|exec)\s+)?(?:i|install|ci|add|test|t|build|lint|[\w:-]*(?:test|build|lint)[\w:-]*)|npx\s+(?:jest|vitest|eslint|tsc|playwright|next)|jest|vitest|eslint|tsc|pytest|python3?\s+-m\s+(?:pytest|unittest|pip)|tox|pip3?\s+install|uv\s+(?:sync|pip|add)|poetry\s+(?:install|add)|cargo\s+(?:build|test|check|clippy|install)|go\s+(?:build|test|get|mod)|(?:\.[\\/])?(?:gradlew|mvnw)(?:\.bat)?|gradle|mvn|flutter\s+(?:test|build|analyze|pub|run)|dart\s+(?:test|analyze|pub)|composer\s+(?:install|update|require|test)|php\s+(?:artisan\s+(?:test|migrate)|spark\s+\S+)|(?:vendor[\\/]bin[\\/])?phpunit|dotnet\s+(?:build|test|restore)|docker\s+(?:build|logs|pull|push|compose\s+(?:build|up|logs|pull))|docker-compose\s+(?:build|up|logs|pull)|make|cmake|bundle\s+install|rspec|apt(?:-get)?\s+\S+|brew\s+install|terraform\s+(?:init|plan|apply)|adb\s+logcat|journalctl)(?=\s|$)/;
const HARMLESS = /^(?:cd|pushd|popd|export|set|echo|true|source|\.|sleep|mkdir|Set-Location|\$env:\w+\s*=.*|[A-Z_][A-Z0-9_]*=\S*)(?=\s|$)/;
const PIPE_OK = /^(?:tee)(?=\s|$)/;

// Every step must be known-noisy or silent. One unknown step and the output is untouched.
function isNoisy(command) {
  if (/<<|\$\(|`/.test(command)) return false;
  const steps = command.replace(/\d?>&\d|&>\s*\S+/g, '').split(/&&|\|\||;|\n/).map((s) => s.trim()).filter(Boolean);
  let noisy = false;
  for (const step of steps) {
    const [head, ...pipes] = step.split('|').map((s) => s.trim().replace(/^(?:[A-Z_][A-Z0-9_]*=\S*\s+)+/, '').replace(/^(?:sudo|time)\s+/, ''));
    if (pipes.some((p) => !PIPE_OK.test(p))) return false;
    if (NOISY.test(head)) noisy = true;
    else if (!HARMLESS.test(head)) return false;
  }
  return noisy;
}

const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g;
const SIGNAL = /\b(?:errors?|err!|fail(?:ed|ure|ures|ing)?|fatal|panic(?:ked)?|exception|traceback|assert\w*|expected|received|warn(?:ing)?s?|deprecated|denied|refused|not found|cannot|unable|undefined|unresolved|vulnerabilit\w+|segfault|killed|timed? ?out|BUILD \w+)\b|[✕✗✘×]|^\s*at .+:\d+|:\d+:\d+/i;
const SHAPE = (l) => l.replace(/\d+/g, '#').trim();

function trimText(text, { minChars = 6000, head = 15, tail = 40, maxSignal = 120 } = {}) {
  if (text.length < minChars) return null;
  const lines = text.replace(ANSI, '').replace(/\r\n/g, '\n').split('\n')
    .map((l) => { const i = l.replace(/\r+$/, '').lastIndexOf('\r'); return i >= 0 ? l.slice(i + 1) : l; });
  const keep = new Set();
  for (let i = 0; i < Math.min(head, lines.length); i++) keep.add(i);
  for (let i = Math.max(0, lines.length - tail); i < lines.length; i++) keep.add(i);
  const shapes = new Map();
  let signals = 0;
  let missed = 0;
  for (let i = head; i < lines.length - tail; i++) {
    if (!SIGNAL.test(lines[i])) continue;
    const shape = SHAPE(lines[i]);
    const n = (shapes.get(shape) || 0) + 1;
    shapes.set(shape, n);
    if (n > 3 || signals >= maxSignal) { missed++; continue; }
    signals++;
    for (let j = Math.max(0, i - 1); j <= Math.min(lines.length - 1, i + 2); j++) keep.add(j);
  }
  const out = [];
  let gap = 0;
  const flush = () => { if (gap) out.push(`[... ${gap} lines cut ...]`); gap = 0; };
  for (let i = 0; i < lines.length; i++) {
    if (!keep.has(i)) { gap++; continue; }
    flush();
    out.push(lines[i].length > 600 ? `${lines[i].slice(0, 600)} [... ${lines[i].length - 600} chars cut ...]` : lines[i]);
  }
  flush();
  const result = out.join('\n');
  if (result.length > text.length * 0.7) return null; // Not worth hiding anything for a small win.
  return { text: result, signalsCut: missed };
}

module.exports = { isNoisy, trimText };
