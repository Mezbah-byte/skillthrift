'use strict';
// Paths, config and small JSON files. Everything lives in ~/.skillthrift.
const fs = require('fs');
const os = require('os');
const path = require('path');

const userHome = () => process.env.SKILLTHRIFT_USER_HOME || os.homedir();
const home = () => process.env.SKILLTHRIFT_HOME || path.join(userHome(), '.skillthrift');
const claudeDir = () => process.env.CLAUDE_CONFIG_DIR || path.join(userHome(), '.claude');
const codexDir = () => process.env.CODEX_HOME || path.join(userHome(), '.codex');
const geminiDir = () => path.join(userHome(), '.gemini');

const DEFAULTS = {
  router: true,
  maxSuggestions: 2,
  terse: 'lite', // off | lite | full | ultra
  trim: { claude: true, codex: false, gemini: false },
  trimMinChars: 6000,
  learning: true,
};

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch { return fallback; }
}

// Write to a temp file and rename, so a parallel hook never reads half a file.
function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value));
  try { fs.renameSync(tmp, file); } catch (e) { fs.rmSync(tmp, { force: true }); throw e; }
}

function config() {
  const saved = readJson(path.join(home(), 'config.json'), {});
  return { ...DEFAULTS, ...saved, trim: { ...DEFAULTS.trim, ...(saved.trim || {}) } };
}

function setConfig(key, value) {
  const file = path.join(home(), 'config.json');
  const saved = readJson(file, {});
  const [a, b] = key.split('.');
  if (b) saved[a] = { ...(saved[a] || {}), [b]: value };
  else saved[a] = value;
  writeJson(file, saved);
}

module.exports = { userHome, home, claudeDir, codexDir, geminiDir, DEFAULTS, readJson, writeJson, config, setConfig };
