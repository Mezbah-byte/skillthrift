# skillthrift

Points your AI agent at the right installed skill for each task, and keeps noisy output from eating its context.

Works in Claude Code. Adapters for Codex CLI and Gemini CLI are included but experimental. Node 18+, no dependencies, no API calls in the background.

## What it does

| Part | What happens |
|---|---|
| **Skill router** | Matches each prompt against the skills you have installed and names the best one or two. About 45 tokens when it speaks, nothing when it has no confident match. Understands English and romanised Bangla. |
| **Output trimmer** | Shortens long build, test and install output. Keeps the start, the end and error or warning lines, and saves the full text to a file the agent can open. Never touches `cat`, `git diff`, `grep` and similar. |
| **Skill finder** | Searches the skills.sh registry, downloads a skill to quarantine and scans it. Nothing is installed until you say yes. |
| **Doctor** | Shows what your installed skills cost in tokens, and which are unused or overlapping. |
| **Reply style** | `off`, `lite`, `full` or `ultra`. Steps aside when the caveman plugin is enabled. |
| **Learning** | Skills you use get a small boost. A skill suggested six times and never used is muted. |

## Install

**Claude Code**

```
claude plugin marketplace add Mezbah-byte/skillthrift
claude plugin install skillthrift@skillthrift
```

**Codex CLI** (experimental, needs a version with plugin hooks)

```
codex plugin marketplace add Mezbah-byte/skillthrift
codex plugin add skillthrift@skillthrift
```

Then review and trust its hooks in `/hooks`. They do not run until you do.

**Gemini CLI** (experimental)

```
gemini extensions install https://github.com/Mezbah-byte/skillthrift
```

If it offers to use `git clone` instead, answer no and try again later. GitHub limits anonymous downloads, and a clone installs without the hooks.

**ChatGPT and Gemini on the web** have no hooks, so routing cannot work there. You can paste the reply style into custom instructions: `node cli/skillthrift.js prompt full`

## Use

The router and trimmer run by themselves. In Claude Code:

- `/skillthrift:doctor` for skill costs
- `/skillthrift:stats` for tokens saved and spent
- `/skillthrift:mode full` for reply style
- "find me a skill for X" to search the registry

Everything is also in the CLI. Run `node cli/skillthrift.js help`.

```
$ node cli/skillthrift.js route "merge these two pdf files"
$ node cli/skillthrift.js set trim.claude off
```

## Accuracy

`npm run eval` scores the router on 84 prompts against a made-up catalogue of 35 skills. It currently gets all of them right, **but the word list was tuned on those prompts**, so read that as a regression test, not a forecast. Replaying real past prompts was much harder: the first version was wrong about two times in three, which is why the router now stays silent unless the evidence is strong. Expect some misses and the odd wrong hint. `route "<task>"` shows why a skill matched.

## Token numbers

`stats` estimates 4 characters per token and subtracts skillthrift's own cost. It does not count reply style savings, since nobody knows how long the reply would have been. It also skips output so large that Claude Code already replaces it with a preview.

## Limits

- Claude Code cannot replace the output of a failed command, so a failing test run is not trimmed.
- Trimming can hide a middle line that matters but does not look like an error. The full file is kept for about a day.
- Claude Code's built-in skills are not files on disk, so the router does not know about them.
- In Codex, skill use is not visible to hooks, so learning is off there.
- The safety scan looks for known patterns. A clean scan does not mean a skill is safe.

## What it runs

Three hooks (`SessionStart`, `UserPromptSubmit`, `PostToolUse`) run `node src/hook.js` from this plugin. They read your installed skills' names and descriptions and Claude Code's plugin settings, add one short line of context, and may shorten build output. They make no network calls and start no other programs.

Only when asked, the CLI does more: `doctor` reads local Claude Code transcripts to count skill use, `find` calls skills.sh, and `inspect` runs `git clone` against github.com without checking files out. `add` copies an inspected skill into your skills folder.

## Privacy

All data stays in `~/.skillthrift`. The log holds skill names and sizes, not prompts. Trimmed output is stored in full in `~/.skillthrift/full-output` and deleted at the first session start after 24 hours, so treat that folder like a build log. Only `find` and `inspect` use the network, and `find` sends your search words to skills.sh.

## Develop

```
npm test
npm run eval -- -v
claude --plugin-dir .
```

## License

MIT
