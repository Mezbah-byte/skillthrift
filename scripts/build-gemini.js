'use strict';
// Gemini only reads hooks from hooks/hooks.json. Claude Code auto-loads that same path but
// uses other event names, so the Gemini extension is assembled in its own folder.
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const out = path.join(root, 'dist', 'gemini');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, 'hooks'), { recursive: true });
for (const d of ['src', 'cli', 'skills']) fs.cpSync(path.join(root, d), path.join(out, d), { recursive: true });
fs.copyFileSync(path.join(root, 'adapters/gemini/hooks.json'), path.join(out, 'hooks/hooks.json'));
fs.copyFileSync(path.join(root, 'adapters/gemini/gemini-extension.json'), path.join(out, 'gemini-extension.json'));
console.log(`Built ${out}\nInstall: gemini extensions install "${out}"`);
