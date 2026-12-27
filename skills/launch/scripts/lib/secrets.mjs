// Patterns that must never reach a frame. Prints where, never the value.
const RULES = [
  ['private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['AWS key', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  ['GitHub token', /\bgh[pousr]_[A-Za-z0-9]{20,}\b|\bgithub_pat_[A-Za-z0-9_]{20,}\b/],
  ['API key', /\b(?:sk|rk|pk)[-_](?:live|test|proj|ant)[-_A-Za-z0-9]{12,}\b|\bAIza[0-9A-Za-z_-]{30,}\b|\bxox[abprs]-[A-Za-z0-9-]{10,}\b|\bnpm_[A-Za-z0-9]{30,}\b/],
  ['JSON web token', /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/],
  ['password in a URL', /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@]+:[^\s/@]+@/i],
  ['assigned secret', /\b(?:password|passwd|secret|api[_-]?key|access[_-]?token)\b["']?\s*[:=]\s*["']?(?!\$|<|\*{3}|your|xxx|example|changeme)[^\s"',;]{8,}/i],
  ['email address', /\b[A-Za-z0-9._%+-]+@(?!example\.(?:com|org|net)\b|[\w.-]+\.(?:example|test|invalid)\b)[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[a-z]{2,}\b/],
  ['home folder', /(?:\/home\/|\/Users\/|C:\\Users\\)(?!runner\b|user\b|you\b)[A-Za-z0-9._-]+/],
];
export function findSecrets(text) {
  const hits = [];
  text.split('\n').forEach((line, i) => {
    for (const [kind, re] of RULES) {
      const m = re.exec(line);
      if (m) hits.push({ kind, line: i + 1, hint: m[0].slice(0, 3) + '…' });
    }
  });
  return hits;
}
