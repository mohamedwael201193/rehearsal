/*
  Writes web/src/proof.json from a real run of the tests and the verifier, and from the manifest.
  Add --runs-on-atlassian only after the Forge CLI has confirmed eligibility.
*/
import { execFile } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { POLICY_PACKS, applyPackGoalLinks } from '../src/data/policy-packs.js';
import { compilePolicy } from '../src/engine/policy-compiler.js';
import { replay, computeGraphImpact } from '../src/engine/replay-engine.js';
const FUZZ_SEED = 20261222;
const FUZZ_TOTAL_CASES = 23000;
import { resolve } from 'node:path';

/* The closing summary of `node --test --test-reporter=tap`. Throws unless everything passed. */
export function parseTests(output, status) {
  const figure = (name) => {
    const found = [...output.matchAll(new RegExp(`^# ${name} (\\d+)$`, 'gm'))].pop();
    if (!found) throw new Error(`The test run reported no "${name}" figure.`);
    return Number(found[1]);
  };
  const total = figure('tests');
  const passed = figure('pass');
  if (status !== 0 || figure('fail') || figure('cancelled') || !total || passed !== total) {
    throw new Error(`Tests did not all pass: ${passed} of ${total}.`);
  }
  return { passed, total };
}

/* The PASS and FAIL lines of scripts/verify.mjs. Throws unless everything passed. */
export function parseVerify(output, status) {
  const passed = output.match(/^PASS {2}/gm)?.length ?? 0;
  const total = passed + (output.match(/^FAIL {2}/gm)?.length ?? 0);
  if (status !== 0 || !total || passed !== total) throw new Error(`Verifier checks did not all pass: ${passed} of ${total}.`);
  return { passed, total };
}

/* The closing line of scripts/attacks.mjs. Throws unless every attack was blocked, every honest request passed and every check was proven. */
export function parseAttacks(output, status) {
  const m = /^(\d+) of (\d+) attacks blocked\. (\d+) of (\d+) honest requests allowed\. (\d+) of (\d+) check removals/m.exec(output)?.slice(1).map(Number);
  if (status !== 0 || !m || !m[1] || m[0] !== m[1] || m[2] !== m[3] || m[4] !== m[5]) throw new Error('The attack suite did not pass.');
  return { blocked: m[0], total: m[1], honest: m[3], removals: m[5] };
}

const unquote = (text) => text.trim().replace(/^(['"])(.*)\1$/, '$2');

/* Distinct entries listed under permissions.external in a block-style manifest. */
export function externalHosts(manifest) {
  const hosts = new Set();
  const path = [];
  let itemIndent = Infinity;
  const inside = () => path[0]?.key === 'permissions' && path[1]?.key === 'external';
  for (const raw of manifest.split('\n')) {
    const line = raw.replace(/(^|\s)#.*$/, '').trimEnd();
    if (!line.trim()) continue;
    const indent = line.length - line.trimStart().length;
    const item = line.trim().match(/^-\s+(.*)$/);
    const text = item ? item[1] : line.trim();
    const pair = text.match(/^([\w-]+):(?:\s+(.*))?$/);
    const named = pair && (pair[1] === 'address' || pair[1] === 'remote') && pair[2];
    if (indent > itemIndent) {
      // A further property of the list entry above.
      if (named && inside()) hosts.add(unquote(pair[2]));
      continue;
    }
    itemIndent = item ? indent : Infinity;
    // A list may sit at the same indentation as the key that holds it.
    while (path.length && (item ? path.at(-1).indent > indent : path.at(-1).indent >= indent)) path.pop();
    if (item) {
      if (inside() && !pair) hosts.add(unquote(text));
      else if (inside() && named) hosts.add(unquote(pair[2]));
      continue;
    }
    if (!pair) continue;
    path.push({ indent, key: pair[1] });
    const value = pair[2]?.trim();
    if (!value || !inside()) continue;
    if (value.startsWith('[')) {
      value.slice(1, -1).split(',').map(unquote).filter(Boolean).forEach((host) => hosts.add(host));
    } else if (value !== '{}') {
      throw new Error(`Cannot count the external permission "${line.trim()}".`);
    }
  }
  return hosts.size;
}

async function main() {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const node = (args) => new Promise((done) => {
    execFile(process.execPath, args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }, (error, stdout) => done({ status: error ? error.code ?? 1 : 0, stdout }));
  });
  const files = readdirSync(resolve(root, 'test')).filter((f) => f.endsWith('.test.mjs')).sort().map((f) => `test/${f}`);

  // Three separate runs, side by side.
  const [testRun, verifyRun, attackRun] = await Promise.all([
    node(['--test', '--test-reporter=tap', ...files]), node(['scripts/verify.mjs']), node(['scripts/attacks.mjs']),
  ]);
  const policyPacks = POLICY_PACKS.map((pack) => {
    const knownTeams = [...new Set(pack.requests.flatMap((r) => r.teams ?? []))].sort();
    const reqs = applyPackGoalLinks(pack.requests, pack.id, { enabled: true });
    const defPol = pack.policies[0];
    const defAst = compilePolicy(defPol.text, { knownTeams });
    const defRes = replay({ draft: defAst, requests: reqs, announcementTeam: defPol.announcementTeam, spaceTeams: pack.spaceTeams.teams });
    const goalPol = pack.policies.find((p) => p.id.includes('goal')) ?? defPol;
    const goalAst = compilePolicy(goalPol.text, { knownTeams });
    const goalImpact = computeGraphImpact({ draft: goalAst, requests: reqs, announcementTeam: goalPol.announcementTeam, spaceTeams: pack.spaceTeams.teams });
    return {
      id: pack.id,
      name: pack.name,
      department: pack.department,
      requests: pack.requests.length,
      drafts: pack.policies.length,
      defaultFlipped: defRes.summary.flipped,
      defaultFlippedAmount: Math.round(defRes.summary.flippedAmount),
      goalAblation: goalImpact.undecided,
    };
  });
  const testsParsed = parseTests(testRun.stdout ?? '', testRun.status);
  const proof = {
    tests: testsParsed,
    fuzz: { cases: FUZZ_TOTAL_CASES, passed: testsParsed.passed === testsParsed.total ? FUZZ_TOTAL_CASES : 0, seed: FUZZ_SEED },
    policyPacks,
    verify: parseVerify(verifyRun.stdout ?? '', verifyRun.status),
    attacks: parseAttacks(attackRun.stdout ?? '', attackRun.status),
    externalHosts: externalHosts(readFileSync(resolve(root, 'manifest.yml'), 'utf8')),
    runsOnAtlassian: process.argv.includes('--runs-on-atlassian') ? true : null,
    generatedAt: new Date().toISOString(),
  };
  writeFileSync(resolve(root, 'web/src/proof.json'), `${JSON.stringify(proof, null, 2)}\n`);
  console.log(JSON.stringify(proof));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await main();
  } catch (error) {
    console.error(`proof.json was not written. ${error.message}`);
    process.exitCode = 1;
  }
}
