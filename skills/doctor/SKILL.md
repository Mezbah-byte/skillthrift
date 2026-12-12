---
name: doctor
description: Show what installed skills cost in tokens, and which are unused or overlapping.
disable-model-invocation: true
---

Run `node "${CLAUDE_PLUGIN_ROOT}/cli/skillthrift.js" doctor` (add `--host codex` or `--host gemini` in those agents) and show the result. Suggest at most three changes, most tokens saved first. Change nothing unless the user asks.
