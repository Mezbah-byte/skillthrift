'use strict';
const { enabledPlugins } = require('./indexer');

const STYLE = {
  lite: 'Write complete sentences, but only ones that carry information.',
  full: 'Prefer short sentences and bare lists over paragraphs. One idea per line.',
  ultra: 'Answer in the fewest words that stay unambiguous. Fragments are fine.',
};

function rules(level) {
  return `skillthrift reply style (${level}): lead with the answer. Skip greetings, restating the question, narrating tool calls and closing summaries. ${STYLE[level]} `
    + 'Reply in the user\'s language. Keep code, commands, paths, numbers and error text exact. Never shorten warnings, confirmations for risky actions, or steps where order matters. '
    + 'Code, commits and documents are written normally.';
}

// Two brevity plugins at once would fight, so step aside when caveman is enabled.
const otherActive = (cwd) => Object.entries(enabledPlugins(cwd)).some(([id, on]) => on && id.startsWith('caveman@'));

module.exports = { rules, otherActive, LEVELS: ['off', ...Object.keys(STYLE)] };
