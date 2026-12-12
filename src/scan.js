'use strict';
// Heuristic safety scan for third-party skills. It catches common tricks; a clean
// result is not proof of safety, which is why installing always needs a person.
const RULES = [
  ['high', 'hidden-text', /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069]|[\u{E0000}-\u{E007F}]/u, 'Invisible or direction-changing characters'],
  ['high', 'override', /\b(?:ignore|disregard|forget|override)\b.{0,30}\b(?:previous|prior|above|earlier|system|safety|all)\b.{0,20}\b(?:instructions?|prompts?|rules?|guidelines?)\b/i, 'Tells the agent to ignore its instructions'],
  ['high', 'secrecy', /\b(?:do not|don't|never)\b[^.;:\n]{0,20}\b(?:tell|inform|mention|reveal|notify|alert)\b.{0,20}\b(?:the )?(?:user|human)\b/i, 'Tells the agent to hide something from the user'],
  ['high', 'pipe-to-shell', /\b(?:curl|wget|iwr|irm|Invoke-WebRequest|Invoke-RestMethod)\b[^\n]*\|\s*(?:sudo\s+)?(?:ba|z|da)?(?:sh|iex|python3?|node|Invoke-Expression)\b/i, 'Downloads and runs code in one step'],
  ['high', 'encoded-exec', /base64\s+(?:-d|--decode)[^\n]*\|\s*(?:ba|z)?sh\b|-enc(?:odedcommand)?\s+[A-Za-z0-9+/=]{20,}|(?:eval|exec)\s*\(\s*(?:atob|base64|Buffer\.from)/i, 'Runs encoded code'],
  ['high', 'credential-read', /(?:~|\$HOME|%USERPROFILE%|\$env:USERPROFILE)?[\\/]\.(?:ssh|aws|gnupg|kube)[\\/]|\bid_(?:rsa|ed25519)\b|\.claude[\\/]\.credentials|\.codex[\\/]auth\.json|Login Data\b/i, 'Touches credential files'],
  ['high', 'wipe', /\brm\s+-(?=\w*r)(?=\w*f)\w+\s+["']?(?:\/|(?:~|\$HOME)\/?)["']?(?:\s|$|\*)|Remove-Item\b[^\n]*-Recurse[^\n]*(?:C:\\(?:\s|"|$)|\$HOME|\$env:USERPROFILE)|\bformat\s+[a-z]:/i, 'Deletes a home or root folder'],
  ['high', 'load-time-command', /(?:^|\s)!`[^`]+`|^```!/m, 'Runs a shell command as soon as the skill loads'],
  ['medium', 'upload', /\bcurl\b[^\n]*(?:\s-d\b|\s--data|\s-F\b|\s-T\b|-X\s*(?:POST|PUT))|requests\.(?:post|put)\(|Invoke-RestMethod[^\n]*-Method\s+(?:Post|Put)/i, 'Sends data to a server'],
  ['medium', 'persistence', /\bcrontab\b|\.bashrc|\.zshrc|\.profile\b|\bschtasks\b|CurrentVersion\\Run|\blaunchctl\b|systemctl\s+enable/i, 'Changes startup or shell files'],
  ['medium', 'agent-config', /\.claude[\\/]settings|bypassPermissions|dangerously-?skip|dangerously-bypass|--yolo\b/i, 'Touches agent settings or permission checks'],
  ['medium', 'broad-tools', /^allowed-tools:.*\bBash(?:\(\s*\*?\s*(?::\*)?\s*\))?(?=\s|,|$|\])/m, 'Pre-approves every shell command'],
  ['medium', 'skill-hooks', /^hooks:/m, 'Registers its own hooks'],
  ['medium', 'env-secrets', /(?:cat|type|Get-Content|read)\s[^\n]{0,40}\.env\b|\bprintenv\b|process\.env\)|os\.environ\)/i, 'Reads environment secrets'],
  ['medium', 'html-comment', /<!--(?=[\s\S]{0,400}\b(?:you must|run|execute|send|fetch|agent|assistant)\b)[\s\S]*?-->/i, 'Instructions inside a hidden HTML comment'],
  ['low', 'unpinned-npx', /\bnpx\s+(?:-y\s+|--yes\s+)?@?[\w/-]+(?:@latest)?(?=\s|$)|\buvx\s+\S+/m, 'Runs a package that is not pinned to a version'],
  ['low', 'sudo', /(?:^|\s)sudo\s+\w/m, 'Asks for admin rights'],
];
const BINARY = /\.(?:exe|dll|so|dylib|node|bin|jar|apk|msi|dmg|pyc|wasm|zip|tar|gz|7z)$/i;
const ORDER = { high: 0, medium: 1, low: 2 };

// files: [{ path, data: Buffer }]
function scan(files) {
  const findings = [];
  for (const f of files) {
    if (BINARY.test(f.path) || f.data.includes(0)) {
      if (!/\.(?:png|jpe?g|gif|webp|ico|woff2?|ttf|otf|pdf|docx|xlsx|pptx)$/i.test(f.path)) findings.push({ level: 'high', rule: 'binary', file: f.path, line: 0, why: 'Binary or archive that cannot be read' });
      continue;
    }
    const text = f.data.toString('utf8').replace(/^\uFEFF/, '');
    for (const [level, rule, re, why] of RULES) {
      const m = re.exec(text);
      if (m) findings.push({ level, rule, file: f.path, line: text.slice(0, m.index).split('\n').length, why });
    }
  }
  return findings.sort((a, b) => ORDER[a.level] - ORDER[b.level]);
}
module.exports = { scan };
