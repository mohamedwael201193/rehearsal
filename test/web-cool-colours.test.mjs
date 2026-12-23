import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, relative } from 'node:path';

// No warm colour (red, orange, amber, yellow, cream, terracotta, pink, warm grey) anywhere in the UI sources.
const root = fileURLToPath(new URL('..', import.meta.url));
const walk = (path) => (statSync(path).isDirectory()
  ? readdirSync(path).flatMap((name) => walk(join(path, name))) : [path]);
const files = ['web/src', 'web/index.html', 'web/public', 'assets'].flatMap((p) => walk(join(root, p)))
  .filter((f) => /\.(css|jsx?|mjs|json|html|svg)$/.test(f));

const NAMED_WARM = ('red|darkred|crimson|firebrick|indianred|lightcoral|salmon|darksalmon|lightsalmon|orange|darkorange|orangered|tomato|coral'
  + '|gold|yellow|lightyellow|lemonchiffon|lightgoldenrodyellow|goldenrod|darkgoldenrod|palegoldenrod|papayawhip|moccasin|peachpuff|khaki|darkkhaki'
  + '|yellowgreen|greenyellow|olive|olivedrab|pink|lightpink|hotpink|deeppink|palevioletred|mediumvioletred|magenta|fuchsia|orchid|plum'
  + '|violet|brown|maroon|saddlebrown|sienna|chocolate|peru|sandybrown|burlywood|tan|rosybrown|wheat|navajowhite|bisque|blanchedalmond|cornsilk'
  + '|beige|ivory|linen|oldlace|floralwhite|antiquewhite|seashell|mistyrose|lavenderblush|snow');
// A named colour only counts where a colour can be written: after a colour property or attribute, or in a gradient.
const NAMED = new RegExp(`(?:color|colour|fill|stroke|background|border(?:-[a-z]+)?|outline|shadow|stop-color|--[\\w-]+)\\s*[:=]\\s*[{'"\`\\s]*(?:[\\w.#%()-]+\\s+)*?(${NAMED_WARM})(?![\\w-])`, 'gi');
const GRADIENT = new RegExp(`gradient\\([^;{}]*?(?<![\\w-])(${NAMED_WARM})(?![\\w-])`, 'gi');

function hslToRgb(h, s, l) {
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  return [0, 8, 4].map((n) => 255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))));
}
const channel = (raw) => (raw.endsWith('%') ? parseFloat(raw) * 2.55 : parseFloat(raw));

export function literals(text) {
  const out = [];
  for (const m of text.matchAll(/(?<![&\w-])#([0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{4}|[0-9a-f]{3})(?![\w-])/gi)) {
    let hex = m[1];
    if (hex.length < 6) hex = [...hex].map((c) => c + c).join('');
    out.push({ raw: m[0], rgb: [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) });
  }
  for (const m of text.matchAll(/\b(rgb|hsl)a?\(\s*([^)]*)\)/gi)) {
    const parts = m[2].split(/[\s,/]+/).filter(Boolean);
    if (parts.length < 3 || parts.slice(0, 3).some((p) => Number.isNaN(parseFloat(p)))) continue;
    out.push({
      raw: m[0],
      rgb: m[1].toLowerCase() === 'rgb' ? parts.slice(0, 3).map(channel)
        : hslToRgb(((parseFloat(parts[0]) % 360) + 360) % 360, parseFloat(parts[1]) / 100, parseFloat(parts[2]) / 100),
    });
  }
  return out;
}

/* Warm: hue from magenta through red to yellow-green, with any tint at all (so warm greys fail too). */
export function warm([r, g, b]) {
  const max = Math.max(r, g, b);
  const chroma = max - Math.min(r, g, b);
  if (chroma < 2) return false;
  const sector = max === r ? ((g - b) / chroma + 6) % 6 : max === g ? (b - r) / chroma + 2 : (r - g) / chroma + 4;
  const hue = sector * 60;
  return hue < 75 || hue > 290;
}

test('the check itself tells warm from cool', () => {
  for (const c of ['#dc2626', '#f87171', '#f0e8d5', '#EDF2AE', '#9f1239', 'rgb(245 158 11)', 'hsl(30, 80%, 50%)', '#e7e5e4']) {
    assert.ok(warm(literals(c)[0].rgb), c);
  }
  for (const c of ['#2563eb', '#059669', '#f8fafc', '#eaeaea', '#475569', '#7dd3fc', 'rgb(16 185 129 / .6)']) {
    assert.ok(!warm(literals(c)[0].rgb), c);
  }
  assert.ok('fill="orange"'.match(NAMED));
});

test('no warm colour literal in the web sources or assets', () => {
  assert.ok(files.length > 50);
  const found = [];
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    for (const { raw, rgb } of literals(text)) if (warm(rgb)) found.push(`${relative(root, file)}: ${raw}`);
    for (const re of [NAMED, GRADIENT]) for (const m of text.matchAll(re)) found.push(`${relative(root, file)}: ${m[1]}`);
  }
  assert.deepEqual([...new Set(found)], []);
});

test('no token still says crimson, and no site or project keys are written in', () => {
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    assert.doesNotMatch(text, /crimson/i, relative(root, file));
    assert.doesNotMatch(text, /burnrate|BURN-|GLECYPQP/i, relative(root, file));
  }
});

test('nothing in the interface is set below 13px', () => {
  const small = [];
  for (const file of files.filter((f) => /^web\/src\/(workspace|shell|ui|styles|printer|app|ds|site)\//.test(relative(root, f)))) {
    const text = readFileSync(file, 'utf8');
    for (const m of text.matchAll(/(?:font-size\s*[:=]\s*[{'"]*|fontSize\s*[:=]\s*[{'"]*|font:\s*(?:\d{3}\s+|italic\s+)*)(\d+(?:\.\d+)?)(?:px)?(?=[^\d.%a-z]|px)/g)) {
      if (Number(m[1]) < 13 && Number(m[1]) > 0) small.push(`${relative(root, file)}: ${m[0]}`);
    }
  }
  assert.deepEqual(small, []);
});
