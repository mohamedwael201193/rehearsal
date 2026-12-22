/* Pure geometry of the story stage: (data, size, progress) -> what is drawn. No state, so it rewinds exactly. */
import { scoreModel } from '../score/scoreModel.js';
import { clauseParts } from '../workspace/model.js';
import { stateAfter } from './storyModel.js';

const LINE_OF = { REFUSED: 0, NEEDS_VP: 1, NEEDS_FINANCE: 2, AUTO_APPROVED: 3, UNDECIDED: 4 };
export const LINE_NAMES = ['Refused', 'VP', 'Finance', 'Approved', 'Undecided'];
/* The dashed line sits a little apart from the four answers. */
const LINE_AT = [0, 1, 2, 3, 4.35];

export const clamp = (n) => (n > 0 ? Math.min(n, 1) : 0);
const ramp = (p, from, to) => clamp((p - from) / (to - from));
const ease = (t) => t * t * (3 - 2 * t);
const mix = (a, b, t) => a + (b - a) * t;

/* Where each step is complete; the stacked layout draws exactly these. */
export const STEP_AT = [0, 0.49, 0.72, 1];
export const stepAt = (p) => (p < 0.23 ? 0 : p < 0.53 ? 1 : p < 0.79 ? 2 : 3);

export function phases(p) {
  return {
    toScore: ease(ramp(p, 0.17, 0.26)),
    answer: ramp(p, 0.26, 0.47),
    gather: ramp(p, 0.52, 0.66),
    condense: ramp(p, 0.77, 0.92),
  };
}

/* The sentence to show: the one behind most changes among those that name an amount. */
export function pickSentence(ast, result) {
  const flips = new Map(result.clauses.map((c) => [c.clauseId, c.flipped]));
  const rules = ast.clauses.filter((c) => c.enabled && c.kind !== 'setting');
  const measured = (t) => ['amount', 'percent', 'days', 'hours'].includes(t.type);
  const withAmount = rules.filter((c) => c.tokens.some(measured));
  const clause = [...(withAmount.length ? withAmount : rules)]
    .sort((a, b) => (flips.get(b.id) ?? 0) - (flips.get(a.id) ?? 0))[0];
  if (!clause) return { id: null, before: ast.source, amount: '', after: '', count: ast.clauses.length };
  const token = clause.tokens.find((t) => measured(t) && t.start >= clause.span.start);
  const text = clause.rawText;
  if (!token) return { id: clause.id, before: text, amount: '', after: '', count: rules.length };
  const from = token.start - clause.span.start;
  return { id: clause.id, before: text.slice(0, from), amount: token.rawText, after: text.slice(from + token.rawText.length), count: rules.length };
}

/* What may be said about people who will not be told. Unknown is never read as nobody. */
export function audienceWords(gap) {
  const unknown = gap?.unknown.length ?? 0;
  const unchecked = unknown ? `${unknown} could not be checked.` : '';
  if (!gap || gap.status === 'NOT_REQUESTED') {
    return { head: 'Could not be checked.', note: 'No announcement team is chosen.' };
  }
  const team = gap.announcementTeam;
  if (gap.missing.length) {
    const n = gap.missing.length;
    return { head: `${n} ${n === 1 ? 'person is' : 'people are'} not in ${team}.`, note: unchecked };
  }
  if (gap.status === 'COMPLETE') return { head: `Everyone affected is in ${team}.`, note: '' };
  return { head: 'Could not be checked.', note: unknown ? `Teams are unknown for ${unknown} ${unknown === 1 ? 'person' : 'people'}.` : 'Teams are unknown.' };
}

/* Everything that does not depend on size or scroll. */
export function storyData({ requests, result, ast, firstReview = 'Finance' }) {
  const base = scoreModel({ requests, traces: result.traces, playhead: 0 });
  const done = scoreModel({ requests, traces: result.traces });
  const gap = result.audienceGap;
  const people = [];
  const at = new Map();
  for (const [kind, list] of [['covered', gap?.covered], ['missing', gap?.missing], ['unknown', gap?.unknown]]) {
    for (const person of list ?? []) {
      at.set(person.accountId, people.length);
      people.push({ id: person.accountId, name: person.displayName ?? 'Unknown person', kind });
    }
  }
  const byId = new Map(requests.map((q) => [q.id, q]));
  const notes = done.notes.map((note, i) => {
    const request = byId.get(note.id);
    const old = LINE_OF[base.notes[i].line];
    const person = at.get(request?.requester?.accountId) ?? at.get(request?.approver?.accountId);
    return {
      id: note.id,
      frac: (i + 0.5) / done.notes.length,
      from: old,
      to: LINE_OF[note.line],
      changed: note.changed,
      mark: note.direction,
      person: note.changed && note.direction !== 'UNDECIDED' ? person ?? null : null,
    };
  });
  // Every sentence in force, with the amounts that can be changed marked.
  const sentences = ast.clauses.filter((c) => c.enabled).map((clause) => ({
    id: clause.id,
    parts: clauseParts(clause).map((part) => ({ at: part.at, text: part.text, amount: ['amount', 'percent', 'days', 'hours'].includes(part.token?.type) })),
  }));
  return { lineNames: LINE_NAMES.map((n) => (n === 'Finance' ? firstReview : n)), notes, people, gap, requests, result, ast, sentences, sentence: pickSentence(ast, result), words: audienceWords(gap) };
}

function peopleLayout(people, box, gap) {
  const narrow = box.w < 500;
  const radius = narrow ? 14 : Math.max(16, Math.min(22, box.w / 30));
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const rx = box.w / 2 - radius - (narrow ? 4 : 18);
  const ry = box.h / 2 - radius - (narrow ? 8 : 18);
  const team = { cx, cy, rx: rx * 0.5, ry: ry * 0.5, name: gap?.announcementTeam ?? null };
  const outside = people.filter((p) => p.kind !== 'covered');
  const inside = people.length - outside.length;
  const perRow = Math.max(1, Math.min(inside, Math.floor((team.rx * 1.4) / (radius * 2.6))));
  let out = 0;
  let inn = 0;
  const placed = people.map((person) => {
    if (person.kind === 'covered') {
      const row = Math.floor(inn / perRow);
      const inRow = Math.min(perRow, inside - row * perRow);
      const col = inn % perRow;
      inn += 1;
      return { ...person, r: radius, x: cx + (col - (inRow - 1) / 2) * radius * 2.8, y: cy + 8 + row * radius * 2.8 };
    }
    const angle = -Math.PI / 2 + ((out + 0.5) * 2 * Math.PI) / outside.length;
    out += 1;
    return { ...person, r: radius, x: cx + Math.cos(angle) * rx, y: cy + Math.sin(angle) * ry, angle };
  });
  return { people: placed, team, narrow };
}

export function paperBox(width, height) {
  const w = Math.min(440, width - 32);
  const h = Math.max(360, Math.min(540, height - 48));
  return { x: (width - w) / 2, y: Math.max(12, (height - h) / 2), w, h };
}

export function storyScene(data, box, progress) {
  // A box not measured yet counts as empty, so no coordinate can come out as NaN.
  const width = Number.isFinite(box?.width) ? box.width : 0;
  const height = Number.isFinite(box?.height) ? box.height : 0;
  const p = clamp(progress);
  const phase = phases(p);
  const narrow = width < 500;
  const pad = narrow ? 16 : 32;
  const labels = narrow ? 92 : 104;

  /* The score area grows from a strip under the sentence to most of the stage. */
  const top = mix(height * (narrow ? 0.45 : 0.55), 150, phase.toScore);
  const bottom = height - mix(narrow ? 76 : 60, narrow ? 72 : 80, phase.toScore);
  const score = { x: pad + labels, y: top, w: width - 2 * pad - labels, h: Math.max(100, bottom - top) };
  const lineY = LINE_AT.map((at) => score.y + (at / LINE_AT[4]) * score.h);

  const areaTop = narrow ? 132 : 100;
  const area = { x: pad, y: areaTop, w: width - 2 * pad, h: height - areaTop - pad };
  const audience = peopleLayout(data.people, area, data.gap);

  const paper = paperBox(width, height);
  const roomy = paper.w >= 400 && paper.h >= 460;
  const mini = { x: paper.x + 24, y: paper.y + (roomy ? 138 : 108), w: paper.w - 48, h: paper.h - (roomy ? 306 : 264) };
  const miniY = LINE_AT.map((at) => mini.y + (at / LINE_AT[4]) * mini.h);

  // The staff comes in once the other sentences have faded.
  const appear = ramp(phase.toScore, 0.4, 1);
  const count = data.notes.length;
  const head = phase.answer * (count + 3);
  const slot = score.w / Math.max(1, count);
  const size = Math.max(5.5, Math.min(12, slot * 1.15));
  const counts = [0, 0, 0, 0, 0];
  const gathered = data.people.map(() => 0);
  const expected = data.people.map(() => 0);
  let answered = 0;

  const notes = data.notes.map((note, i) => {
    const t = ease(clamp((head - i) / 3));
    if (t >= 0.5) answered += 1;
    counts[t >= 0.5 ? note.to : note.from] += 1;
    const lead = (i / Math.max(1, count - 1)) * 0.35;
    const g = ease(clamp((phase.gather - lead) / 0.65));
    const c = ease(clamp((phase.condense - lead * 0.6) / 0.79));

    let x = score.x + note.frac * score.w;
    let y = mix(lineY[note.from], lineY[note.to], t);
    const fromY = note.changed && t > 0 ? lineY[note.from] : null;
    let opacity = note.changed && t >= 0.5 ? 1 : mix(0.75, 0.5, phase.answer);
    let scale = 1;
    const person = note.person === null ? null : audience.people[note.person];
    if (person) {
      expected[note.person] += 1;
      if (g >= 1) gathered[note.person] += 1;
      x = mix(x, person.x, g);
      y = mix(y, person.y, g);
      opacity *= 1 - ease(ramp(g, 0.8, 1));
      scale = mix(1, 0.8, g);
    } else {
      opacity *= 1 - ease(ramp(phase.gather, 0, 0.45));
    }
    let stemY = null;
    let stem = fromY === null ? 0 : 1 - ease(person ? ramp(g, 0, 0.3) : ramp(phase.gather, 0, 0.45));
    if (c > 0) {
      const sx = person ? person.x : area.x + area.w / 2;
      const sy = person ? person.y : area.y + area.h / 2;
      x = mix(sx, mini.x + note.frac * mini.w, c);
      y = mix(sy, miniY[note.to], c);
      opacity = ease(ramp(c, 0, 0.35)) * (note.changed ? 1 : 0.5);
      scale = mix(1, Math.min(1, 7 / size), c);
      stem = note.changed ? ease(ramp(c, 0.85, 1)) : 0;
      if (note.changed) stemY = miniY[note.from];
    } else if (stem > 0) {
      stemY = fromY;
    }
    return {
      id: note.id, x, y, opacity: opacity * appear, scale, stem: stemY === null ? 0 : stem, stemY,
      mark: t >= 0.5 ? note.mark : 'UNCHANGED', paper: c >= 0.5,
    };
  });

  const people = audience.people.map((person, i) => ({
    ...person,
    // A person appears as their first request arrives; those with no changed note appear with the group.
    shown: (expected[i]
      ? mix(ease(ramp(phase.gather, 0.3, 0.75)), 1, gathered[i] / expected[i])
      : ease(ramp(phase.gather, 0.5, 1))) * (1 - ease(ramp(phase.condense, 0, 0.3))),
  }));

  const state = stateAfter(data.result, data.requests, answered);
  return {
    p, phase, narrow, roomy, pad, size, score, lineY, counts, mini, miniY, paper, team: audience.team,
    notes, people, state,
    scoreAlpha: appear * (1 - ease(ramp(phase.gather, 0, 0.4))),
    teamAlpha: ease(ramp(phase.gather, 0.25, 0.7)) * (1 - ease(ramp(phase.condense, 0, 0.3))),
    paperAlpha: ease(ramp(phase.condense, 0.1, 0.55)),
  };
}
