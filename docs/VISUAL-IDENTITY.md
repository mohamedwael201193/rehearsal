# Rehearsal: visual identity and interface plan

## The idea: the score

You rehearse a piece before you perform it. A spending rule has five possible answers, so Rehearsal draws five lines, like a staff. Every past request is a note on the line of its answer. Change the rule and notes move to another line; a stem shows where each one came from.

The score is the brand, the chart and the hero. It is drawn from real results, never decoration. No clefs, no piano keys, no musical puns in the text.

**Lines, top to bottom:** Refused, VP, Finance, Approved. Below them, set apart and dashed: Undecided.

**Notes**
- Unchanged: a small solid ink dot on its line.
- Changed: a hollow ring on the old line, a stem, and a larger solid mark on the new line.
- Direction has its own colour and shape, so colour is never alone: loosened is an emerald circle, tightened a cobalt diamond, refused a crimson square, undecided an ink ring with a question mark.
- Order: left to right by request key. Position never means time or size.

## Colour

| Token | Value | Use |
|---|---|---|
| `--paper` | `#FFFFFF` | Page, receipt |
| `--mist` | `#F7F9FC` | Alternate band |
| `--line` | `#DCE3EC` | Hairlines, staff |
| `--fog` | `#EDF2F7` | Pressed and hover |
| `--ink` | `#0B0F19` | Text, primary button, printer body |
| `--slate` | `#475569` | Secondary text |
| `--emerald` | `#059669` | Loosened (text use `#047857`) |
| `--crimson` | `#DC2626` | Refused (text use `#B91C1C`) |
| `--cobalt` | `#2563EB` | Tightened, focus, editable values |

Never: cream, beige, amber, sepia, purple, gradients, glass, glow, dark sections with dark text. Undecided uses ink and a dash, not yellow. The only shadow is under the receipt.

## Type

Plus Jakarta Sans for everything, JetBrains Mono for request keys, the receipt and digests. Both are bundled from npm, because the Forge app may not load anything from outside. Fallbacks: `system-ui`, `ui-monospace`.

| Role | Desktop | Mobile |
|---|---|---|
| Hero headline | 68/70, weight 700, -0.035em | 38/42 |
| Section headline | 44/48, 700, -0.03em | 30/34 |
| Policy text | 24/38, 500 | 19/32 |
| Result sentence | 32/38, 700 | 24/30 |
| Body | 17/28 | 16/26 |
| Small, the minimum | 14/20 | 14/20 |

Money uses tabular figures. No uppercase tracking, no eyebrow labels, no badges in rows. At most one short supporting sentence under any headline. If a label can be removed without loss, remove it.

## Layout

Wrap 1200, gutters 40 (20 on mobile), 8px base, 120 between sections (72 on mobile). Square corners on data, 8px on controls. Hairlines separate; boxes are rare. The score always runs the full width of its container.

## Hosted page, in order

1. **Hero with the score.** Headline: "Rehearse the rule before you publish it." Under it: "Run a draft spending rule on last quarter's requests and see which answers change." Actions: "Try the rule" (to the workspace), "Print a receipt". The full score is visible in the first screen at 1280x800 and 390x844, already showing its first changes.
2. **The scroll rehearsal.** A sticky stage. Scroll position is the playhead: requests 1 to 48 are answered in order, the clause deciding the current one is marked in the policy beside it, and two figures count up: answers changed and dollars affected. Scrolling up rewinds exactly, because state is computed from position alone. Reduced motion shows the finished score with no sticky travel.
3. **Workspace.** The real tool. Policy on the left, score and results on the right.
4. **Who has not been told.** The affected people outside the announcement team, from the same result.
5. **Receipt printer.**
6. **How it works.** One architectural hairline drawing: policy text, rules, requests, teams from Teamwork Graph, receipt. Three short sentences.
7. **Footer.** "Sample data: 48 invented requests" and what the hosted page does not do: no Jira, no Teamwork Graph, no Confluence.

**Inside Jira and Confluence:** only the workspace, the people section and the printer. No hero, no story.

## Workspace

- **Policy.** Three drafts and "Write your own" as plain text tabs. The policy reads as normal sentences, one clause a line. Dollar amounts and teams are cobalt with an underline, and editable: selecting one opens a small popover with minus, plus, a slider and a typed value, or a team list. Each clause has one switch. Undo, Redo and Reset sit together.
- **Write your own.** A plain text area, compiled as you type. Sentences that are not understood are quoted back with the compiler's message.
- **Result sentence.** "21 of 48 answers change. $40,621 affected." Then the score.
- **Below the score.** One list, three views: Changed, Undecided, All. A row: key, summary, amount, team, "Finance to Approved". Selecting a row or a note highlights both and shows the explanation.
- **Finance load.** One sentence: "Finance reviews 17 requests instead of 26."
- **Teamwork Graph.** One switch, "Simulate empty Teamwork Graph". Affected requests drop to Undecided with "Team unknown" and an inline team choice. The app never says nobody is missing when teams are unknown.
- **Primary action.** "Publish with proof". Secondary: "Print receipt".

## Printer

A matte ink body with a paper slot, drawn in SVG, about 420 wide. Paper is pure white with teeth top and bottom, cut by a generated clip path. It feeds in steps, one printed row at a time with small irregular pauses, about 2.2 seconds, and can be interrupted. The body moves by one pixel per step; one green light means ready. Reduced motion shows the printed receipt at once.

The receipt states: policy title, date and time, answers changed, net dollars, counts by direction, undecided, people not told, where teams came from, data source, and "Tamper-evident SHA-256 digest" with the full value on several lines. Actions: Copy digest, Download as text, Download as JSON, Print again.

**Net dollars** is the loosened total minus the tightened and refused totals, labelled "Net change", with its direction in words.

## Motion

- Notes move with a transform, 420ms, `cubic-bezier(.2,.8,.2,1)`, staggered at most 6ms each. Scrubbing a slider is immediate.
- Nothing loops. Nothing fades in on scroll. Content is readable without scripts of motion.
- Reduced motion removes travel, never information.

## Access

Text contrast 4.5:1 or better, targets 44px on touch, visible cobalt focus ring, popovers close with Escape and return focus. The score has a text summary and the list beside it carries the same facts. No horizontal page scrolling at 360px.

---

# Component contracts

React 19 and Vite, plain CSS. No Tailwind, no animation or chart library. JSX with ES modules.

```
web/
  package.json  vite.config.js  index.html
  src/main.jsx  App.jsx  bridge.js  useRehearsal.js  format.js
  src/styles/tokens.css  base.css
  src/score/Score.jsx  score.css  scoreModel.js
  src/workspace/Workspace.jsx  PolicyEditor.jsx  ValuePopover.jsx  RequestList.jsx  AudienceGap.jsx  JiraTools.jsx  workspace.css
  src/printer/ReceiptPrinter.jsx  PrinterDialog.jsx  receiptModel.js  printer.css
  src/story/Hero.jsx  ScrollRehearsal.jsx  HowItWorks.jsx  story.css
```

**Rehearsal state** (`useRehearsal(bridge)`), passed as `r`:

```
r.mode 'demo'|'forge'      r.context (getWorkspaceContext data)
r.policies  r.policyId  r.selectPolicy(id)  r.title  r.setCustomText(text)   // id 'custom' for own text
r.ast  r.setAst(ast)  r.undo()  r.redo()  r.reset()  r.canUndo  r.canRedo
r.requests  r.result (replay result)  r.run (Forge Run or an equivalent)  r.sourceLabel
r.simulateEmpty  r.setSimulateEmpty(bool)
r.announcementTeam  r.setAnnouncementTeam(team)
r.assignTeam(accountId, teams)          // demo: local; forge: saveTeamOverride
r.ownerDecisions  r.setOwnerDecision(requestId, verdict|null)
r.selectedId  r.select(id|null)
r.receipt        // from createReceipt; its timestamp is fixed when printing starts
r.publish({spaceId, title})  r.status 'loading'|'ready'|'working'|'error'  r.error
```

In both modes edits replay instantly in the browser with the shared engine on the loaded requests. The server recomputes at publication.

- `<Score result requests playhead? selectedId? onSelect? compact? />`: `playhead` is 0 to requests.length and may be fractional; omitted means all. Notes after the playhead stay on their old line. `scoreModel.js` holds pure functions with tests.
- `<ReceiptPrinter r autoPrint? />` and `<PrinterDialog r open onClose publication? />`.
- `<Hero r onTry onPrint />`, `<ScrollRehearsal r />`, `<HowItWorks />`.
- `bridge.js` exports `createBridge()` with `mode` and one async function per handler in CONTRACTS.md, each returning `{ok, data}` or `{ok, error}`.
