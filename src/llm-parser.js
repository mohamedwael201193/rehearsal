// Hosted web demo only. Never imported by the Forge app.
// A model may only reword the text; the deterministic compiler decides what it means.
import { compilePolicy } from './engine/policy-compiler.js';

const PROMPT = 'Rewrite this spending policy into short, simple sentences, one rule each. ' +
  'Keep every number, team name and condition exactly. Add nothing. Return only the rewritten text.';
const TEAMS = ['Marketing', 'Sales', 'Engineering', 'Support', 'HR', 'Legal', 'Operations', 'Design', 'Product'];

function providers(env) {
  const groq = ['GROQ_API_KEY', 'GROQ_API_KEY_2', 'GROQ_API_KEY_3', 'GROQ_API_KEY_4'].map((name, i) => ({
    route: `groq-${i + 1}`, key: env[name],
    url: 'https://api.groq.com/openai/v1/chat/completions', model: 'openai/gpt-oss-120b'
  }));
  return [
    ...groq,
    { route: 'cerebras', key: env.CEREBRAS_API_KEY, url: 'https://api.cerebras.ai/v1/chat/completions', model: 'gpt-oss-120b' },
    { route: 'openrouter-free', key: env.OPENROUTER_API_KEY_FREE, url: 'https://openrouter.ai/api/v1/chat/completions', model: 'google/gemma-4-26b-a4b-it:free' }
  ].filter((p) => p.key);
}

const numbers = (text) => [...String(text).matchAll(/(\d[\d,]*(?:\.\d+)?)\s*([km]\b)?/gi)]
  .map((m) => Number(m[1].replace(/,/g, '')) * ({ k: 1e3, m: 1e6 }[m[2]?.toLowerCase()] || 1))
  .sort((a, b) => a - b);
const mentions = (text, team) =>
  new RegExp(`\\b${team.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(text);
const unparsed = (ast) => ast.clauses.filter((c) => c.kind === 'unparsed').length;

export function checkRewrite(original, rewrite, knownTeams = []) {
  if (numbers(original).join('|') !== numbers(rewrite).join('|')) return 'NUMBERS_CHANGED';
  const fromAst = compilePolicy(rewrite, { knownTeams }).clauses.flatMap((c) => [
    ...(c.conditions?.teams || []),
    ...(c.exceptions || []).flatMap((e) => e.conditions?.teams || [])
  ]);
  for (const team of new Set([...TEAMS, ...knownTeams, ...fromAst])) {
    if (mentions(original, team) !== mentions(rewrite, team)) return 'TEAMS_CHANGED';
  }
  return null;
}

export async function parsePolicyWithFailover(text, { fetch, env = {}, timeoutMs = 8000, knownTeams = [] } = {}) {
  if (typeof text !== 'string' || !text.trim() || text.length > 20000) {
    throw new TypeError('text must be a non-empty string of at most 20000 characters');
  }
  const direct = compilePolicy(text, { knownTeams });
  const attempts = [];
  for (const p of providers(env)) {
    const ctrl = new AbortController();
    let timer;
    try {
      const request = (async () => {
        const res = await fetch(p.url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${p.key}` },
          body: JSON.stringify({
            model: p.model, temperature: 0,
            messages: [{ role: 'system', content: PROMPT }, { role: 'user', content: text }]
          }),
          signal: ctrl.signal
        });
        if (!res.ok) return { failure: `HTTP_${res.status}` };
        const data = await res.json();
        return { rewrite: String(data?.choices?.[0]?.message?.content || '').trim() };
      })();
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => {
          ctrl.abort();
          reject(new Error('timeout'));
        }, timeoutMs);
      });
      const { rewrite, failure } = await Promise.race([request, timeout]);
      let reason = failure || (rewrite ? checkRewrite(text, rewrite, knownTeams) : 'EMPTY');
      if (!reason) {
        const ast = compilePolicy(rewrite, { knownTeams });
        if (!unparsed(ast)) return { route: p.route, text: rewrite, ast, attempts };
        reason = 'NOT_UNDERSTOOD';
      }
      attempts.push({ route: p.route, reason });
    } catch {
      // Error text is dropped: it could repeat request headers.
      attempts.push({ route: p.route, reason: ctrl.signal.aborted ? 'TIMEOUT' : 'REQUEST_FAILED' });
    } finally {
      clearTimeout(timer);
    }
  }
  return { route: 'deterministic', text, ast: direct, attempts };
}
