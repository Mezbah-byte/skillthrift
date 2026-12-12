'use strict';
// Single entry point for every host: node hook.js <claude|codex|gemini>
// Any failure exits 0 with no output, so a bug here can never block a session.
const fs = require('fs');
const path = require('path');
const S = require('./store');

const host = ['claude', 'codex', 'gemini'].includes(process.argv[2]) ? process.argv[2] : 'claude';
const EVENT = { BeforeAgent: 'UserPromptSubmit', AfterTool: 'PostToolUse' };
const SHELLS = new Set(['Bash', 'PowerShell', 'run_shell_command']);

const sessionFile = (id) => path.join(S.home(), 'sessions', `${String(id || 'none').replace(/[^\w-]/g, '_').slice(0, 80)}.json`);
const context = (input, text) => ({ hookSpecificOutput: { hookEventName: input.hook_event_name, additionalContext: text } });

function prune(dir, maxAgeMs) {
  try {
    for (const f of fs.readdirSync(dir)) {
      const p = path.join(dir, f);
      if (Date.now() - fs.statSync(p).mtimeMs > maxAgeMs) fs.rmSync(p, { force: true });
    }
  } catch { /* nothing to prune */ }
}

function onSessionStart(input, cfg) {
  const { log } = require('./stats');
  prune(path.join(S.home(), 'sessions'), 7 * 864e5);
  prune(path.join(S.home(), 'full-output'), 864e5);
  // After a compaction earlier suggestions are gone from context, so allow them again.
  fs.rmSync(sessionFile(input.session_id), { force: true });
  if (cfg.router) require('./indexer').load(host, input.cwd, { fresh: true });
  const terse = require('./terse');
  if (!terse.LEVELS.includes(cfg.terse) || cfg.terse === 'off' || (host === 'claude' && terse.otherActive(input.cwd))) return null;
  const text = terse.rules(cfg.terse);
  log({ type: 'terse', session: input.session_id, chars: text.length });
  return context(input, text);
}

function onPrompt(input, cfg) {
  // Gemini CLI can put SessionStart context in front of the first prompt.
  const prompt = String(input.prompt || '').replace(/^\s*<hook_context>[\s\S]*?<\/hook_context>/, '').trim();
  if (!cfg.router || !prompt || /^[/!$<]/.test(prompt)) return null;
  const { log, learn, weights } = require('./stats');
  log({ type: 'prompt', session: input.session_id });
  const state = S.readJson(sessionFile(input.session_id), { seen: [] });
  const skills = require('./indexer').load(host, input.cwd).filter((s) => !s.manual);
  const found = require('./matcher').pick(prompt, skills, { max: cfg.maxSuggestions, weight: cfg.learning ? weights() : undefined })
    .map((r) => r.name).filter((n) => !state.seen.includes(n) && /^[\w.:@/-]{1,100}$/.test(n));
  if (!found.length) return null;
  const text = `skillthrift: installed skill that may fit this request: ${found.join(' or ')}. If it fits, load it before starting. If not, ignore this and don't mention it.`;
  state.seen.push(...found);
  S.writeJson(sessionFile(input.session_id), state);
  if (cfg.learning) for (const n of found) learn(n, 'shown');
  log({ type: 'suggest', session: input.session_id, skills: found, chars: text.length });
  return context(input, text);
}

function shellOutput(r) {
  if (typeof r === 'string') return { text: r, wrap: (t) => t };
  if (r && typeof r.stdout === 'string' && !r.isImage) {
    // stderr is kept whole: it is usually short and usually the part that matters.
    return { text: r.stdout, wrap: (t) => ({ ...r, stdout: t }) };
  }
  if (r && typeof r.llmContent === 'string') return { text: r.llmContent, wrap: (t) => t };
  return null;
}

function onTool(input, cfg) {
  const { log, learn } = require('./stats');
  const used = input.tool_input && (input.tool_name === 'Skill' ? input.tool_input.skill : input.tool_name === 'activate_skill' ? input.tool_input.name : null);
  if (used) {
    if (cfg.learning) learn(used, 'used');
    log({ type: 'used', session: input.session_id, skill: used });
    return null;
  }
  if (!cfg.trim[host] || !SHELLS.has(input.tool_name)) return null;
  // Very large output: Claude Code already saves it to a file and shows a short preview.
  if (input.tool_response && input.tool_response.persistedOutputPath) return null;
  const { isNoisy, trimText } = require('./trim');
  const out = shellOutput(input.tool_response);
  if (!out || !isNoisy(String((input.tool_input || {}).command || ''))) return null;
  const cut = trimText(out.text, { minChars: cfg.trimMinChars });
  if (!cut) return null;
  const dir = path.join(S.home(), 'full-output');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, `${Date.now()}-${process.pid}.log`);
  fs.writeFileSync(file, out.text, { mode: 0o600 });
  const note = `[skillthrift shortened this output${cut.signalsCut ? `; ${cut.signalsCut} similar error/warning lines also cut` : ''}. Full text: ${file}]`;
  const text = `${note}\n${cut.text}`;
  log({ type: 'trim', session: input.session_id, before: out.text.length, after: text.length });
  if (host === 'claude') return { hookSpecificOutput: { hookEventName: 'PostToolUse', updatedToolOutput: out.wrap(text) } };
  return { decision: host === 'gemini' ? 'deny' : 'block', reason: text };
}

function main() {
  const input = JSON.parse(fs.readFileSync(0, 'utf8').replace(/^﻿/, ''));
  const cfg = S.config();
  // Codex hooks never see which skill was used, so every suggestion would look ignored.
  if (host === 'codex') cfg.learning = false;
  const event = EVENT[input.hook_event_name] || input.hook_event_name;
  const run = { SessionStart: onSessionStart, UserPromptSubmit: onPrompt, PostToolUse: onTool }[event];
  const result = run && run(input, cfg);
  if (result) process.stdout.write(JSON.stringify(result));
}

try { main(); } catch (e) { if (process.env.SKILLTHRIFT_DEBUG) process.stderr.write(`${e.stack}\n`); }
