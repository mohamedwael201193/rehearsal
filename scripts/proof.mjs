/*
  Writes web/src/proof.json from a real run of the tests and the verifier, and from the manifest.
  Add --runs-on-atlassian only after the Forge CLI has confirmed eligibility.
*/
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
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

function main() {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const node = (args) => spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const files = readdirSync(resolve(root, 'test')).filter((f) => f.endsWith('.test.mjs')).sort().map((f) => `test/${f}`);

  const testRun = node(['--test', '--test-reporter=tap', ...files]);
  const verifyRun = node(['scripts/verify.mjs']);
  const proof = {
    tests: parseTests(testRun.stdout ?? '', testRun.status),
    verify: parseVerify(verifyRun.stdout ?? '', verifyRun.status),
    externalHosts: externalHosts(readFileSync(resolve(root, 'manifest.yml'), 'utf8')),
    runsOnAtlassian: process.argv.includes('--runs-on-atlassian') ? true : null,
    generatedAt: new Date().toISOString(),
  };
  writeFileSync(resolve(root, 'web/src/proof.json'), `${JSON.stringify(proof, null, 2)}\n`);
  console.log(JSON.stringify(proof));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(`proof.json was not written. ${error.message}`);
    process.exitCode = 1;
  }
}
