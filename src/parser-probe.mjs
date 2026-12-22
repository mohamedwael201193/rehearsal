import fs from 'node:fs';

// Load .env.llm without ever printing secret values
function loadEnv(path) {
  const env = {};
  if (!fs.existsSync(path)) return env;
  for (const line of fs.readFileSync(path, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq < 1) continue;
    const k = trimmed.slice(0, eq).trim();
    let v = trimmed.slice(eq + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    env[k] = v;
  }
  return env;
}

const SAMPLE_POLICY = [
  'Purchases up to $500 need no approval.',
  'Marketing may spend up to $1,000 on events without Finance approval.',
  'New suppliers always go to Finance.',
  'Purchases over $5,000 are refused unless pre-budgeted.'
].join(' ');

const SYSTEM_PROMPT = `Extract structured spending policy clauses as strict JSON:
{"clauses":[{"id":"c1","raw":"...","maxAmountUsd":number|null,"minAmountUsd":number|null,"team":string|null,"category":string|null,"newSupplier":boolean|null,"outcome":"auto_approve"|"needs_finance"|"refuse"}]}
Return ONLY valid JSON, no markdown fences.`;

// Deterministic regex/AST fallback parser ($0, offline, <1ms)
export function deterministicParsePolicy(text) {
  const sentences = text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const clauses = [];
  let idx = 1;
  for (const raw of sentences) {
    const lower = raw.toLowerCase();
    const moneyMatch = raw.match(/\$\s*([0-9][0-9,]*(?:\.[0-9]+)?)/);
    const amount = moneyMatch ? Number(moneyMatch[1].replace(/,/g, '')) : null;

    let maxAmountUsd = null;
    let minAmountUsd = null;
    if (amount !== null) {
      if (/\b(over|above|exceeding|more than|greater than)\b/.test(lower)) {
        minAmountUsd = amount;
      } else {
        maxAmountUsd = amount;
      }
    }

    let team = null;
    const teamMatch = raw.match(/\b(Marketing|Sales|Engineering|Support|HR|Legal|Finance|Operations|Design)\b/i);
    if (teamMatch && !/\bgo to\s+Finance\b/i.test(raw) && !/\bFinance approval\b/i.test(raw)) {
      team = teamMatch[1];
    } else if (/^\s*(Marketing|Sales|Engineering|Support|HR|Legal|Operations|Design)\b/i.test(raw)) {
      team = raw.match(/^\s*(Marketing|Sales|Engineering|Support|HR|Legal|Operations|Design)\b/i)[1];
    }

    let category = null;
    const catMatch = lower.match(/\bon\s+(events|travel|software|hardware|contractors|training|ads|catering)\b/);
    if (catMatch) category = catMatch[1];

    const newSupplier = /\bnew supplier(s)?\b/.test(lower) ? true : null;

    let outcome = 'needs_finance';
    if (/\b(refused|rejected|denied|blocked|not allowed|prohibited)\b/.test(lower)) {
      outcome = 'refuse';
    } else if (/\b(no approval|without finance approval|auto[- ]?approv|automatically approved)\b/.test(lower)) {
      outcome = 'auto_approve';
    } else if (/\b(go to finance|needs finance|finance approval|require(s)? finance)\b/.test(lower)) {
      outcome = 'needs_finance';
    }

    clauses.push({
      id: `c${idx++}`,
      raw,
      maxAmountUsd,
      minAmountUsd,
      team,
      category,
      newSupplier,
      outcome
    });
  }
  return { clauses };
}

function validateParsed(obj) {
  if (!obj || !Array.isArray(obj.clauses) || obj.clauses.length !== 4) {
    return { valid: false, reason: `expected 4 clauses, got ${obj?.clauses?.length ?? 'none'}` };
  }
  const outcomes = obj.clauses.map((c) => c.outcome);
  const hasAuto = outcomes.filter((o) => o === 'auto_approve').length >= 2;
  const hasFin = outcomes.includes('needs_finance');
  const hasRef = outcomes.includes('refuse');
  const has500 = obj.clauses.some((c) => Number(c.maxAmountUsd) === 500);
  const has1000 = obj.clauses.some((c) => Number(c.maxAmountUsd) === 1000);
  const has5000 = obj.clauses.some((c) => Number(c.minAmountUsd) === 5000 || Number(c.maxAmountUsd) === 5000);
  const hasMkt = obj.clauses.some((c) => typeof c.team === 'string' && c.team.toLowerCase() === 'marketing');
  const hasNewSup = obj.clauses.some((c) => c.newSupplier === true);
  const score = [hasAuto, hasFin, hasRef, has500, has1000, has5000, hasMkt, hasNewSup].filter(Boolean).length;
  return { valid: score >= 7, score, totalChecks: 8 };
}

async function callOpenAICompat({ name, url, apiKey, model }) {
  const t0 = Date.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model,
        temperature: 0,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: SAMPLE_POLICY }
        ]
      }),
      signal: ctrl.signal
    });
    const ms = Date.now() - t0;
    if (!res.ok) {
      const txt = (await res.text()).slice(0, 180);
      return { name, model, ok: false, status: res.status, ms, error: txt };
    }
    const data = await res.json();
    const content = data?.choices?.[0]?.message?.content || '';
    const cleaned = content.replace(/^\s*```(?:json)?\s*/i, '').replace(/\s*```\s*$/i, '').trim();
    const parsed = JSON.parse(cleaned);
    const check = validateParsed(parsed);
    return { name, model, ok: check.valid, status: res.status, ms, check, clauseCount: parsed?.clauses?.length };
  } catch (err) {
    return { name, model, ok: false, ms: Date.now() - t0, error: String(err?.message || err).slice(0, 160) };
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  const env = loadEnv('/workspace/codegeist-2026/project2/.env.llm');
  const providers = [
    env.GROQ_API_KEY && { name: 'groq-primary', url: 'https://api.groq.com/openai/v1/chat/completions', apiKey: env.GROQ_API_KEY, model: 'openai/gpt-oss-120b' },
    env.GROQ_API_KEY_2 && { name: 'groq-key2', url: 'https://api.groq.com/openai/v1/chat/completions', apiKey: env.GROQ_API_KEY_2, model: 'openai/gpt-oss-120b' },
    env.GROQ_API_KEY_3 && { name: 'groq-key3', url: 'https://api.groq.com/openai/v1/chat/completions', apiKey: env.GROQ_API_KEY_3, model: 'openai/gpt-oss-120b' },
    env.GROQ_API_KEY_4 && { name: 'groq-key4', url: 'https://api.groq.com/openai/v1/chat/completions', apiKey: env.GROQ_API_KEY_4, model: 'openai/gpt-oss-120b' },
    env.CEREBRAS_API_KEY && { name: 'cerebras', url: 'https://api.cerebras.ai/v1/chat/completions', apiKey: env.CEREBRAS_API_KEY, model: 'gpt-oss-120b' },
    env.OPENROUTER_API_KEY_FREE && { name: 'openrouter-free', url: 'https://openrouter.ai/api/v1/chat/completions', apiKey: env.OPENROUTER_API_KEY_FREE, model: 'google/gemma-4-26b-a4b-it:free' }
  ].filter(Boolean);

  const results = [];
  for (const p of providers) {
    results.push(await callOpenAICompat(p));
  }

  const t0 = Date.now();
  const det = deterministicParsePolicy(SAMPLE_POLICY);
  const detMs = Date.now() - t0;
  const detCheck = validateParsed(det);
  results.push({ name: 'deterministic-fallback', model: 'regex-ast-v1', ok: detCheck.valid, status: 200, ms: detMs, check: detCheck, clauseCount: det.clauses.length });

  console.log(JSON.stringify({ policy: SAMPLE_POLICY, results, deterministicSample: det }, null, 2));
}

main();
