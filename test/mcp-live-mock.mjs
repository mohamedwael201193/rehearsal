// Test-only preload (node --import): replaces global fetch with a mocked Jira Cloud site.
import { appendFileSync } from 'node:fs';

const mode = process.env.MOCK_MODE ?? 'ok';
const timeout = AbortSignal.timeout.bind(AbortSignal);
if (mode === 'timeout') AbortSignal.timeout = () => timeout(100);

const issue = (n) => ({
  id: String(1000 + n),
  key: `PUR-${n}`,
  changelog: { histories: [] },
  fields: {
    summary: `Licence ${n}`,
    description: { type: 'doc', content: [`Amount: $${n * 100}`, 'Vendor: approved', 'Category: software', 'Decision: Finance approved']
      .map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })) },
    reporter: { accountId: 'u1', displayName: 'Test Person' },
    created: `2026-10-${String((n % 28) + 1).padStart(2, '0')}T10:00:00.000+0000`,
    status: { name: 'Done' },
    labels: ['purchase-request'],
  },
});
const reply = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers });

globalThis.fetch = async (url, init) => {
  const { host, pathname } = new URL(url);
  appendFileSync(process.env.MOCK_LOG, `${JSON.stringify({ method: init.method, host, pathname, redirect: init.redirect, body: init.body })}\n`);
  if (mode === 'timeout') {
    return new Promise((resolve, reject) => {
      const alive = setTimeout(() => {}, 5000);
      init.signal.addEventListener('abort', () => { clearTimeout(alive); reject(init.signal.reason); });
    });
  }
  // Hostile answers echo the credentials, which must not come back out.
  if (mode === '401' || mode === '429') return reply({ errorMessages: [init.headers.Authorization] }, Number(mode));
  if (mode === 'redirect') return reply({}, 302, { location: 'https://elsewhere.example/' });
  if (mode === 'throw') throw new TypeError(`bad header ${init.headers.Authorization}`);
  if (mode === 'huge') return new Response('x'.repeat(20_000_001));
  if (pathname === '/rest/api/3/field') return reply([]);
  if (pathname === '/rest/api/3/project/search') return reply({ values: [] });
  if (pathname === '/rest/api/3/issuetype') return reply([]);
  if (pathname === '/rest/api/3/search/jql') {
    const { nextPageToken, maxResults } = JSON.parse(init.body);
    const from = Number(nextPageToken ?? 0);
    const to = Math.min(from + Math.min(maxResults, 2), 5); // pages of two, five issues
    return reply({ issues: Array.from({ length: to - from }, (_, i) => issue(from + i + 1)), isLast: to === 5, ...(to < 5 && { nextPageToken: String(to) }) });
  }
  return reply({}, 404);
};
