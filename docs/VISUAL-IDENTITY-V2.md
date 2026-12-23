# Rehearsal: visual identity V2

> Kept for history. The interface was rebuilt on 23 December 2026; `web/src/site` and `web/src/app` replace the pages described here.

This replaces the layout, motion and section rules of `VISUAL-IDENTITY.md`. The core idea stays: **the score**. Five lines are the five possible answers, every past request is a note, and a changed request moves to a new line with a stem back to its old one. `CONTRACTS.md` still governs data shapes.

## 1. Principles

1. **One true object, shown at three scales.** The 48 requests appear as 48 cubes (hero), 48 ticks (counter stage, scrubber) and 48 notes (score, receipt). It is always the same data in the same order, FIN-101 to FIN-148.
2. **Motion shows the engine working.** Everything that moves is driven by a replay result. No decorative particles, blobs, orbits or glow fog.
3. **Complete on first paint.** Content is readable before any animation starts. A trigger that never fires must never hide content or leave a counter at 0.
4. **True figures only.** Every figure on screen is computed from `src/engine` or read from `proof.json`. Never type a result into JSX. Label invented requests "Sample data".

## 2. Colour (strict)

| Token | Value | Use |
|---|---|---|
| `--paper` | #FFFFFF | page, raised cards |
| `--mist` | #F7F9FC | section ground under white cards |
| `--fog` | #EDF2F7 | meter tracks, hover, inactive |
| `--line` | #DCE3EC | hairlines on light |
| `--slate` | #475569 | secondary text on light |
| `--ink` | #0B0F19 | text on light, ground of dark stages |
| `--stage-2` | #111827 | raised cards on dark |
| `--stage-line` | #263145 | hairlines on dark |
| `--stage-text` | #A9B6CA | secondary text on dark |
| `--cobalt` | #2563EB | tightened, editable, focus |
| `--emerald` | #059669 | loosened, passed |
| `--crimson` | #DC2626 | refused, error |
| `--cobalt-lit` `--emerald-lit` `--crimson-lit` | #6EA0FF #34D399 #F87171 | the same meanings as text or thin strokes on dark |

No orange, amber, cream, beige, sepia, yellow or purple. No gradients across hues. A shade of one hue is allowed only for the three faces of an isometric solid. Undecided is never a colour: it is an ink (or white) ring with "?". Meaning is never carried by colour alone, so keep circle, diamond, square and ring.

## 3. Type

Plus Jakarta Sans for everything; JetBrains Mono only for request keys, digests and the receipt.

| Role | Desktop | Phone (≤720) |
|---|---|---|
| Hero | clamp(48px, 5.4vw, 76px) / 1.0, 700, -0.04em | 42/44 |
| Counter, lead | clamp(120px, 15vw, 208px) / .86, 700, -0.05em | 104 |
| Counter, other | clamp(48px, 5vw, 72px) / 1, 700, -0.04em | 44 |
| Section | clamp(36px, 4vw, 56px) / 1.04, 700, -0.035em | 32/36 |
| Panel title | 20/26, 700 | 18/24 |
| Body | 17/28 | 16/26 |
| Label | 14/20, 500 | 14/20 |

Nothing is under 12px rendered, including text inside a scaled SVG at 390px. `font-variant-numeric: tabular-nums` on every figure. Sentence case. No all-caps tracked eyebrows and no "01 / 02" numbering. One accent colour never singles out a word in a headline.

## 4. Space and surface

Wrap 1280, gutter 40 (20 on phones). Section padding 144 (80). Radius: 20 for stages, 14 for cards, 10 for controls. Card: white, 1px `--line`, `0 1px 2px rgba(16,24,40,.05), 0 12px 32px -16px rgba(16,24,40,.14)`. Never a bordered card inside a bordered card: divide a panel with hairlines. Breakpoints: 720 and 1080 only.

Section ground order: white hero, **obsidian** counters, white bento and roles, mist dashboard, white story, mist receipt, white proof, obsidian footer.

## 5. Motion

| Name | Value |
|---|---|
| `EASE` | [0.16, 1, 0.3, 1] |
| `EASE_DRAW` | [0.65, 0, 0.35, 1] |
| `SPRING_UI` (tab pill, toggles, inspector) | stiffness 420, damping 36 |
| `SPRING_VALUE` (meters, rings, notes) | stiffness 170, damping 26 |
| `SPRING_PRESS` | stiffness 600, damping 30, press scale .97 |
| Rise | word masked, y 105% to 0, .8s EASE, 45ms stagger, on mount |
| Reveal | y 20 to 0 with opacity, .6s EASE, 60ms stagger, once |
| Draw | pathLength 0 to 1, .8s EASE_DRAW |
| Count | 1.2s EASE, once |

Animate transform, opacity and pathLength only; meters use scaleX and translateX. No `transition: all`. `MotionConfig reducedMotion="user"` wraps the app; under reduced motion counters show final values, loops stop, playback jumps to the end and marquees become a static wrapped list. Ambient loops (hero flow, marquee) pause off screen, when the tab is hidden, and through one visible pause button on the hero stage (WCAG 2.2.2), shared via `AmbientContext`.

Forge's page policy blocks inline `<style>` and `style=""` in HTML. Styles set from script (React `style`, framer-motion) are allowed. Do not use `AnimatePresence mode="popLayout"`, which injects a style tag. Load nothing from the network.

## 6. Shared modules (`web/src/motion/`, `web/src/play/`)

```
motion/tokens.js      EASE, EASE_DRAW, SPRING_UI, SPRING_VALUE, SPRING_PRESS
motion/Rise.jsx       <Rise as="h1" text lines={['..','..']} />       real text for screen readers
motion/Reveal.jsx     <Reveal as="div" delay index className>        visible if the observer never fires (2s fallback)
motion/Counter.jsx    <Counter value format={(n)=>string} />          springs when value changes; final value to screen readers
motion/Meter.jsx      <Meter value max tone label valueText dark />   role="meter", scaleX
motion/Press.jsx      <Press as="button|a" className onClick>         tactile press
motion/Ambient.jsx    <AmbientProvider>, useAmbient() -> {running, toggle, ref-gating helper useLoop(ref)}
play/usePlayback.js   (r) -> { total, answered, playing, finished, state, play(), pause(), toggle(), seek(n), headMotion }
proof.json            { tests:{passed,total}, verify:{passed,total}, externalHosts, runsOnAtlassian, generatedAt }
```

`usePlayback` rests at the end, so the dashboard is complete at first paint. `play()` from the end restarts at 0. A full pass takes 7s. Any change of `r.result` during a pass keeps the playhead and recomputes; `state` comes from `stateAfter` in `story/storyModel.js`, so partial totals always agree with the engine. It plays once by itself when the dashboard first comes 40% into view, never under reduced motion and never after the user has touched it.

`proof.json` is written by `npm run proof` (`scripts/proof.mjs`), which runs the tests and the verifier and reads the manifest. It fails rather than write a count that did not pass. `runsOnAtlassian` is `true` only when passed `--runs-on-atlassian` after the Forge CLI has confirmed eligibility; otherwise `null`, and the interface then says "No external hosts declared" instead.

## 7. Sections

### 7.1 Hero (`web/src/hero/`)
Split 46/54, both visible at 1280×800. Left: Rise headline "Rehearse the rule / before you / publish it."; one sentence; `Launch interactive dashboard` (ink) and `Print live receipt` (outline); one source line: "Sample data · 48 Q4 requests · {passed}/{total} tests passing".

Right: an **isometric replay machine** on a rounded obsidian stage. True isometric projection from one kernel (`iso.js`: `x=(x-y)·cos30, y=(x+y)·sin30-z`), solids with three opaque faces, light from top left, painter's order by x+y then z, non-scaling 1px strokes. Four stations on a shared base joined by conduits lying on the ground plane:
1. **Draft rule**: a thick page slab with ruled lines and one cobalt amount bar.
2. **Teams**: linked discs, one per team in the sample; one disc is a dashed open ring (unknown team).
3. **48 requests**: an 8×6 bed of cubes in request order. As the sweep passes, each cube settles to its real answer: loosened rises emerald, tightened rises cobalt, refused sinks crimson, undecided becomes an open wireframe, unchanged stays slate. This is the centrepiece and takes about half the stage.
4. **Receipt**: a small printer slab feeding a strip of paper.

Pulses travel the conduits in causal order: draft, teams, bed sweep, receipt, on a 9s loop with a 3s hold. Four floating obsidian cards with 1px borders name the stations (Confluence draft, Teamwork Graph, Jira requests, Verdict and receipt), each with one live fact. The last card counts changed answers during the sweep, from the same clock as the cubes. On phones the cards become a 2×2 row under the machine, at full text size.

### 7.2 Counter stage (`web/src/stage/`)
Full-bleed obsidian. One giant `21/48` with a 48-tick strip that lights in request order (shape and colour by direction). Beside it, four figures split by hairlines, not boxed: dollars affected, people the announcement would miss, external hosts called, and Runs on Atlassian. Each has a hairline meter only where a real ratio exists (amount / total amount; missed / everyone affected). No meter is drawn for a zero or a status. Each has a plain source label. Status, not percentages: "Eligible", never "100%". Hosts, not milliseconds.

### 7.3 Bento and roles (`web/src/features/`)
Asymmetric: compiler card 7 columns by 1 row, audience card 5 columns by 2 rows, runtime card 7 columns by 1 row. On hover the border turns cobalt or emerald with a 4px ring at 12% and the diagram replays.
- **Compiler**: a real sentence from the draft splits into its parsed parts (team, amount, vendor, answer) using real token spans.
- **Audience**: announcement team in the middle, affected people around it; reached people solid, missed people hollow with a gap in the line; counts from `audienceGap`.
- **Runtime**: Jira, Confluence, Teamwork Graph and storage inside one Atlassian boundary; the boundary draws closed; nothing crosses it.

**Roles**: vertical tabs (WAI-ARIA tabs, arrow keys; horizontal scroll row on phones) for Finance, Marketing, Support operations, Legal and procurement. The active pill uses `layoutId`. Each panel is a real replay: one draft sentence, one large result, and up to four real changed requests, then `Open in dashboard`, which selects that draft and request.

### 7.4 Dashboard (`web/src/workspace/`, `web/src/score/`, `web/src/play/`)
A white 20px-radius console on mist, divided by hairlines.
- **A. Draft bar**: draft switcher with a sliding pill; undo, redo, reset.
- **B. Playback deck**, obsidian: play/pause/replay, a scrubber (native range) under a 48-tick strip coloured by real direction, and `answered / 48` with the key being answered.
- **C. Three instruments**: *Finance queue* (before track, after fill, "26 to 17 reviews, 34.6% fewer"; undecided stated separately); *Dollar impact* (one segmented bar: loosened, tightened, refused, undecided, with amounts); *Publish readiness* (ring, `n of 3 resolved`, one row per undecided request with one-click answers, `Send all to Finance`, then `Publish with proof` unlocks with a drawn check). With no undecided requests the ring is full and says "Ready".
- **D. Rule and score**: editor 5 columns, score 7. Under the score a fixed-height **inspector** for the hovered, focused or selected request: old answer to new answer, amount, the sentence that decided it, team and where the team came from, and whether requester and approver would hear the announcement. Unknown stays "unknown".
- **E.** Request list (7) and the people the announcement misses (5).

A, B, C and the top of D fit in 1440×900. Editing a value moves notes, meters, ring and rows together. While a slider is dragged, values follow directly without spring lag.

**Score on phones**: answer names and counts live in their own fixed 92px column outside the plot. The plot scrolls sideways with 14px slots and follows the playhead and the selection. No label may ever share space with a note or stem.

In Jira the source tools (project, filter, `Create sample requests`) sit above A. Forge mode shows the dashboard and printer only. Do not rely on `100vh` or sticky in Forge mode: its frame grows with content.

### 7.5 Story (`web/src/story/`)
Pinned, 4 steps over 400vh: Draft, Replay, Untold audience, Receipt. Left: the steps with a vertical rail, scaleY tied to scroll. Right: one stage whose drawing morphs from scroll position, so scrolling up rewinds exactly. All figures from the engine. Under 720px or 640px tall, no pin: four stacked steps, each drawn complete.

### 7.6 Receipt (`web/src/printer/`)
The printer is larger and centred in the right half; the slot must sit in front of the paper, and the paper leaves from inside it. The left half carries the heading, three real stages (Replay, Digest, Print) that tick as they happen, the live digest in mono with changed characters marked when the rule changes, and the actions. Wording: "Tamper-evident SHA-256 digest". Never "signed" or "certified".

### 7.7 Proof wall (`web/src/proof/`)
Four self-drawing checks: tests, verifier checks, Runs on Atlassian (or its fallback), external hosts. Then two opposing marquees of real changed requests, chosen from the current replay, each showing key, amount, old answer to new answer. Unchanged requests never appear there.

## 8. Definition of done

390, 820, 1280 and 1440 wide: no sideways page scroll, one h1, tap targets 44px on touch, body contrast 4.5:1, visible focus. No console errors. Whole page keyboard-usable. Screenshots looked at, not assumed.
