<p align="center">
  <a href="https://rehearsal-policy.vercel.app"><img src="assets/rehearsal-banner.svg" alt="Rehearsal: rehearse the rule before you publish it." width="100%"></a>
</p>

**Rehearsal shows what a new spending rule would do before you publish it: it runs the draft on last quarter's real Jira requests and lists which answers would change.** A Forge app for Jira and Confluence.

## Install and demo

- **Install (production):** [judge installation link](https://developer.atlassian.com/console/install/61cb3d9c-49e4-4072-8f75-c5c442b275e7?signature=AYABeAhdgAMM8h9Ggiulv%2F2851cAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucB2YKVmKwjG%2BFGpQxjcz6mVgAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDAzeP9pzST5r7mm%2FRgIBEIA7l1WgmN%2FoOgtV%2BLOYt7aAVippcrcRPO23rYMQddyI3fOLi%2Fv4dQZAaVi0wSVHiytxOzhfcAUDwUMahXYAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgH1iZg5t7qtk7ILwF3nZCz2AAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMa9RduWvOxY%2BKJEifAgEQgDviaZhYicx2TXfI6%2FY%2FObM9a6QqW4NGK6RzOcU704nXwiIIlWRSwIgcA%2F444iMbDBi4L5%2FXfM3wDfuSbAAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAbZ8zGERrBG8fAELUwd1s0EAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAy0OsxFSI4IL2qEzjUCARCAOwsqHNO81HLAJU9kCCXoTiIWyLj56PybTj5%2FhP9v77nVg2jHtmpAcUsCHDYlCh%2FygKOVUiwdYtMOu4tiAgAAAAAMAAAQAAAAAAAAAAAAAAAAAG%2FtrwL2i4GLl%2BBcxHoQkML%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADIqH%2Bq9uPMqwaqbb7rtHX8pJEu8ygUK16aLdgNZCH1FzYPS3Y7BcUqOa%2FX20qgVMabtw5atf2jZLeD6KUfoPYt6qwI%3D&product=jira&product=confluence)
- **No install:** [live web demo](https://rehearsal-policy.vercel.app), the same engine on 48 invented requests (sample data).
- **Video:** not recorded yet.
- Development (4.3.0) and production (3.1.0) are deployed from the same commit, `a83628b`; later commits change documentation only.

## Live in Jira with Teamwork Graph

<img src="docs/screenshots/06-forge-jira-shell.png" alt="Rehearsal running inside Jira on burnrate.atlassian.net" width="100%">

Observed on 22 December 2026 on `burnrate.atlassian.net` (development install 4.1.0, before the current build), on **13 live Jira issues, BURN-1 to BURN-14**. They are demonstration issues created for this test. Goal `GLECYPQP-1` (On track) is linked to BURN-5, 6 and 7; `GLECYPQP-2` (At risk) to BURN-8, 9 and 10.

The Goal-backed draft changes **7 of 13 answers, $27,350**:

| Outcome | Requests | Amount |
|---|---:|---:|
| Loosened | 2 | $1,190 |
| Tightened | 4 | $25,640 |
| Refused | 1 | $520 |
| Undecided | 3 | no amount on the issue |
| Unchanged | 3 | |

The Finance queue goes from 8 to 3. The 3 undecided issues have no amount; the app says so instead of guessing.

**What the graph decides**, on the same live issues:

| Graph | Undecided |
|---|---:|
| Full | **3** |
| Without team edges | **5** |
| Without goal links | **8** |
| Without the graph | **9** |

Turning Goal links off made BURN-9 to 13 undecided ($19,080), with 5 of 13 changed ($21,200); they were then restored. Team membership was live (Finance and Operations through `atlassianUserInTeams`), and so were goal links (`jiraWorkItemGoals`, `atlassianGoalUpdates`). The space audience query ran and returned nothing, because no team is linked to that space. Goal health is read and shown; this draft has no health condition.

## The weekly habit

Spending rules change a few times a year, but requests arrive every week. Between rule changes:

- **Weekly drift check:** how this week's decisions differ from the published rule. In the live run: 14 requests this week, 6 drifted from the rule, $33,210 exposure.
- **Issue panel** (`Rule check`): the verdict and the deciding sentence on each request.
- **Workflow gate** (optional): a Jira admin can attach it to a transition such as Approve.
- **Rovo agent** and **MCP server:** ask the same questions from chat or from a coding tool.

## Rovo agent

**Rehearsal Policy Advisor** has four read-only actions. Numbers come from the deterministic engine, and the agent cannot publish a rule, approve a request or change an issue.

| Action | What it returns | Example prompt |
|---|---|---|
| `rehearse-policy-draft` | Changed and undecided answers, dollars, sentences not understood, a smallest fix | "Rehearse: Requests over $5,000 need VP approval. Everything else goes to Finance." |
| `check-issue-policy` | The published rule's verdict, deciding sentence and missing facts for one issue | "Does this issue pass the published spending rule?" |
| `ablate-teamwork-graph` | Undecided counts with and without graph edges | "How many answers depend on teams, goals and goal health?" |
| `weekly-drift-check` | This week's requests that drifted from the published rule | "What drifted from the spending rule this week?" |

- **Test locally:** `node --test test/rovo-e2e.test.mjs` runs the actions in a harness with mocked platform responses (6 tests).
- **Try in Jira:** open Rovo chat, pick **Rehearsal Policy Advisor**, and use a prompt above. A live Rovo chat run has not been observed yet.

## MCP server

`npm run mcp` starts a stdio server with no dependencies (protocol `2025-06-18`). Tools: `rehearsal_compile_policy`, `rehearsal_replay_policy`, `rehearsal_find_smallest_fix`, `rehearsal_measure_graph_impact`. It runs on the bundled sample requests or on requests you supply. It makes no network call and does not read Jira.

```json
{ "mcpServers": { "rehearsal": { "command": "node", "args": ["/absolute/path/to/rehearsal/mcp/server.mjs"] } } }
```

Shell test (`initialize`, then `tools/list`):

```bash
printf '%s\n' \
 '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"shell","version":"1"}}}' \
 '{"jsonrpc":"2.0","method":"notifications/initialized"}' \
 '{"jsonrpc":"2.0","id":2,"method":"tools/list"}' | node mcp/server.mjs
```

## Tests

`npm ci && npm test && npm run verify`

- **452** tests, of which 8 start the real MCP server process and 26 cover the Rovo actions
- **18,500** seeded fuzz cases
- **26** verifier checks

## Rule wording and limits

Rules are written in **controlled English**, one rule per sentence. A sentence with any word the compiler does not understand is reported as **not understood** and is not applied.

| Kind | Examples |
|---|---|
| Money: USD, EUR, GBP | "Requests over $5,000 need VP approval." · "Events over €2,000 need CFO approval." · "Requests over £500 need VP approval." |
| Percent, days, weeks, hours | "Discounts over 15% need VP approval." · "Leave over 2 weeks needs Manager approval." (read as an exact number of days) · "Training over 16 hours needs Manager approval." |
| Per person; recurring limits | "Travel up to $150 per person is auto-approved." · "Software over $500 per month needs VP approval." (monthly and annual limits apply to recurring requests) |
| Approvers | VP, CFO, VP Sales, Finance, Manager, Ops Lead, and other named approvers such as Director, Legal, Security, Procurement or "Head of …" |
| Goals | "linked to an on-track goal", "at-risk goal", "off-track goal" |


**Limits:**

- No currency conversion: a request in another currency than the rule's is undecided.
- No cumulative budgets, such as "Marketing over $2,000 per month".
- Compound approvers are not understood.
- A missing fact (amount, percentage, day count, head count) leaves the request undecided.

## Scopes

All 13 scopes in `manifest.yml`. The manifest declares no external hosts, and the Forge app makes no model call.

| Scope | Essential call site in `src/forge` |
|---|---|
| `storage:app` | `twg-client.js`, `storage.js`: published rule, drift records, team cache |
| `read:jira-work` | `jira-adapter.js`: `/rest/api/3/search/jql`, issue, field and project reads |
| `write:jira-work` | `jira-adapter.js`: `/rest/api/3/issue/bulk` and assignee, only to create sample issues after the user confirms |
| `read:jira-user` | `jira-adapter.js`: `/user/bulk`, `/myself`, `/mypermissions`, assignable users |
| `read:graph:user:atlassian` | `twg-client.js`: `atlassianUserInTeams` |
| `read:graph:team:atlassian` | `twg-client.js`: `atlassianTeamMembers`, team names |
| `read:graph:issue:jira` | `twg-client.js`: `jiraWorkItemGoals` starts from an issue |
| `read:graph:goal:atlassian` | `twg-client.js`: `jiraWorkItemGoals` reads goals |
| `read:graph:goal-update:atlassian` | `twg-client.js`: `atlassianGoalUpdates` |
| `read:graph:space:confluence` | `twg-client.js`: `atlassianTeamsBySpace` |
| `read:page:confluence` | `confluence-adapter.js`: read the rule page |
| `write:page:confluence` | `confluence-adapter.js`: publish the rule and receipt |
| `read:space:confluence` | `confluence-adapter.js`: list spaces |

## The problem

Finance, operations, procurement, marketing and HR teams change spending rules a few times a year: a new approval limit, a tighter travel cap, a vendor rule. The rule is written in Confluence, announced, and only then does anyone find out what it does to real requests. Approvers discover surprises one ticket at a time, and the people who wrote the rule cannot see in advance which past decisions it would reverse.

### Why native Jira, Confluence and Jira Service Management don't solve this

| Native option | What it does | What it cannot do |
|---|---|---|
| Jira workflow conditions, validators and approvals | Enforce a rule on requests **from now on** | Show what a **draft** rule would have done to requests already decided |
| Jira Automation rules | Route or flag new issues by field values | Replay a written policy against history, or explain which sentence decided each request |
| Confluence policy pages | Store and announce the rule | Test the wording, flag sentences it cannot read, or list requests the announcement misses |
| JQL filters and dashboards | Count requests by field | Compare two rule versions request by request, or separate "would change" from "cannot decide" |

Rehearsal fills that gap: it compiles the draft rule, replays it on past purchase requests, and shows every answer that would change, every request it cannot decide, and the dollars affected, before the rule is published.

**Who uses it:** the finance or operations lead who owns the spending policy, the approvers who apply it, and the team leads whose requests it changes.

## How it works

<p align="center"><img src="assets/diagram-sequence.svg" alt="How Rehearsal works: the policy owner drafts a rule, the compiler reads it, Teamwork Graph supplies facts, the replay engine compares answers, and the rule is published to Confluence with a SHA-256 receipt." width="100%"></p>

<sub>The compiler keeps a source span for every clause, so each answer can point to the sentence that decided it. The receipt digest covers the rule text and the request inputs.</sub>

## Tour of the product

These four screenshots are from the interface build (desktop at 1440 px, phone at 390 px), running on sample data.

### 1 · Open mid-replay

<table>
<tr>
<td width="72%"><img src="docs/screenshots/01-hero-desktop.png" alt="Rehearsal hero: isometric replay machine showing 48 requests, 21 answers changing, 6 teams from Teamwork Graph"></td>
<td width="28%" valign="top"><img src="docs/screenshots/05-mobile-view.png" alt="Rehearsal hero on a 390 px phone"><br><sub>390 px</sub></td>
</tr>
</table>

The hero opens in the middle of a replay: 48 past requests as cubes, coloured by how their answer moved (loosened, tightened, refused) with undecided shown as a ring with "?". The cards state the draft, the request range, the Teamwork Graph teams and **21 answers change, 3 still undecided**.

### 2 · The quarter in four figures

<img src="docs/screenshots/02-stage-and-features.png" alt="Counter stage with 21/48, dollars affected, people the announcement misses, 0 external hosts, Runs on Atlassian Eligible, and the strip of one mark per request" width="100%">

The obsidian counter stage shows **21/48** past requests that would get a different answer, the dollars affected, the people the announcement would miss, **0** external hosts and Runs on Atlassian **Eligible**. Below it, the compiler shows each word mapped to a rule field, the announcement diagram shows who is missed, and role tabs show the same replay for Finance, Marketing, Support operations and Legal and procurement.

### 3 · Edit the rule and watch the score

<img src="docs/screenshots/03-dashboard-interactive.png" alt="Interactive dashboard on the Sales Discounts sample pack: queue and dollar impact, the Teamwork Graph strip with goal health, percent rules with toggles, suggested fixes and the score" width="100%">

The dashboard plays the replay request by request. Each sentence of the rule has a switch, and amounts, percentages, day counts and team names are editable inline with undo and redo. The score places every request on the line of its answer; a changed request keeps a stem back to its old line, so the direction of each change is visible.

### 4 · Walk the story, leave with a receipt

<img src="docs/screenshots/04-story-and-receipt.png" alt="Receipt printer with a finished receipt and its SHA-256 digest" width="100%">

The scroll story moves forwards and backwards through draft, replay, the undecided audience and the receipt. The receipt printer records the rule, the counts, the changed answers and a SHA-256 digest that anyone can recompute from the same inputs.

## Teamwork Graph

<p align="center"><img src="assets/diagram-twg.svg" alt="Teamwork Graph edges feeding the replay engine, the Remove this edge check, Smallest fix, the issue Rule check and the receipt." width="100%"></p>

| Curated query | Question it answers | What it does |
|---|---|---|
| `atlassianUserInTeams` | Which teams is the requester in? | **Settles answers** for team sentences, such as "Support requests up to $1,000 are auto-approved" |
| `jiraWorkItemGoals` | Is the request linked to a goal? | **Settles answers** for goal sentences, such as "not linked to a goal needs VP approval" |
| `atlassianGoalUpdates` | What is each linked goal's latest health? | **Settles answers** for goal-health wording (on track, at risk, off track) |
| `atlassianTeamMembers` | Who is on a team? | **Confirms membership** when a requester's own team lookup returned nothing |
| `atlassianTeamsBySpace` | Which teams are linked to the announcement space? | Decides **who the announcement would miss**. It does not change a verdict |

**Measured graph impact** (sample data). On the Goal-backed spending draft and the 48-request procurement quarter, undecided requests rise as parts of the graph are removed: **2** with the full graph, **6** without teams, **21** without goal links, **23** without the graph (**2 → 6 → 21 → 23**).

**Goal health ablation** (sample data). On the Sales pack's Goal-backed deal discounts draft (`revops-goal`), **2** requests are undecided with the full graph and **11** when goal health cannot be read; health settles **9** answers. The same check gives 2 → 18 for `ops-goal-travel` and 3 → 15 for `hr-goal-backed`.

**Remove this edge.** Replaying without one edge shows how many answers become undecided. If removing an edge changes nothing, the graph would be decoration; the count shows whether it is.

**Safety rule.** A query that lacks a scope returns success with nothing in it. Rehearsal treats "no goal" or "not in team" as false only when the edge returned data elsewhere in the run or the roster was fully paged; otherwise the fact stays unknown and the request stays undecided.

**Triggers and the graph.** Event triggers have no signed-in user, so they never query the graph; graph-dependent checks resolve when a person opens the issue using their own access.

**Smallest fix.** Given a goal (fewer undecided, fewer Finance reviews, no new refusals), Rehearsal tests real edits, such as moving one threshold to a nearby request amount, switching off one sentence or changing one team, and offers the least disruptive ones, worded as "Best of N edits tested".

**Workflow Gate (Optional).** The `jira:workflowValidator` module (`rehearsal-policy-gate`, shown to admins as "Rehearsal spending policy gate") can be attached by a Jira administrator to any company-managed transition, such as Approve. It checks the issue against the active published rule with the same deterministic engine. It blocks requests the rule refuses or sends to a review tier (VP, CFO, VP Sales, Finance, Manager, Ops Lead), unless the issue carries the `rehearsal-approved` or `finance-approved` label. It lets everything else through: auto-approved requests, requests whose answer depends on team or goal data, every transition while no rule is published, and every transition when the published rule has a sentence that cannot be read. The gate runs as the app and never reads Teamwork Graph. The **Jira & Setup** section shows the gate, the rule it enforces and the bypass label.

The manifest declares these surfaces: `jira:globalPage`, `jira:issueContext` (`Rule check`), `confluence:globalPage`, `confluence:contentBylineItem`, `jira:workflowValidator`, `trigger` (issue created and updated), and `rovo:agent` with four `action` modules.

## Trust model

| What holds | Residual risk / limits |
|---|---|
| Deterministic compiler and replay: same inputs, same answers | The compiler only applies sentences it can read; unreadable sentences are flagged, not interpreted |
| Missing facts produce **undecided**, never a guessed answer | Live data quality: requests without amounts or teams stay undecided until completed |
| SHA-256 receipt over the rule text and request inputs; changing one amount or one character fails verification | A hash proves the receipt matches its inputs; it does not prove who ran it or that the inputs were true |
| No external egress in the manifest; Runs on Atlassian eligible | Graph reads run as the viewing user and follow that user's permissions |
| Graph calls run `asUser`; event triggers never read the graph | Empty graph on a new site stays empty: affected requests are undecided until teams or goals are linked, or a team is set by hand |
| The Rovo actions are read-only and return engine results | The agent words the reply; check figures against the workspace when it matters |

## What is real, what is sample

| Real and live | Sample or simulated |
|---|---|
| Forge app in Jira and Confluence, reading Jira requests and Teamwork Graph as the user | The four packs of 48 invented requests (labelled "Sample data") |
| Publishing the rule and receipt to a Confluence page | Publishing in the hosted web demo, which sends nothing to Confluence |
| Deterministic engine shared by the Forge app and the web demo | Sample goal links on live issues, only when a viewer switches them on; a warning is shown and publishing ignores them |
| [Hosted web demo](https://rehearsal-policy.vercel.app) serving the built interface | |

### Recorded earlier on `burnrate.atlassian.net`
These observations were made on an earlier build and were not repeated for the current one.
- **Confluence publish:** publishing the rule with its receipt succeeded; the published page (`983041`) carries the receipt SHA-256 `116ad62e…`.
- **Workflow gate:** `rehearsal-policy-gate` was attached to the `Done` transition (ID 41) of project `BURN`. Moving `BURN-4` to Done was blocked with: `Blocked by Rehearsal policy (published rule starting "Gift cards are always refused."): Needs VP approval — Requests over $10,000 need VP approval.. Receipt: c2138db05c.`

## Known limits

- The 48-request quarter and the policy pack figures come from invented requests. They do not describe any customer.
- Rules are English only, in the wording above.
- One Jira read covers at most 300 issues; a longer result is marked as cut off.
- Teamwork Graph results depend on the site and the viewer's permissions. Lookups are time and count limited; what is not read stays unknown.
- The workflow gate and the issue trigger never read the graph. The gate is fail-open: it blocks only clear violations.
- Not observed live: a space with linked teams, goal health changing an answer, and a Rovo chat session.
- There is no demo video yet.

## Policy packs

Four packs, each with **48 invented requests (sample data, not a customer's)**, run through the same compiler and replay engine. Figures were reproduced by running the engine in Node; `npm run verify` checks the drafts. All are drafts.

| Pack (department) | Draft (id) | Changes | Undecided | Changed, USD |
|---|---|---:|---:|---:|
| Procurement & Spending (Finance) | Q1 2027 spending policy, the default (`q1-2027`) | 21 | 3 | $40,621 |
| Sales Discounts (RevOps) | Q1 Deal Desk discount policy (`revops-q1`) | 10 | 3 | $37,930 |
| Sales Discounts | Goal-backed deal discounts (`revops-goal`) | 17 | 2 | $58,480 |
| Sales Discounts | Tighter partner & renewal caps (`revops-tight`) | 18 | 2 | $80,280 |
| HR Leave & Access (People Ops) | Q1 leave & access policy (`hr-q1`) | 12 | 4 | $41,830 |
| HR Leave & Access | Goal-backed coverage & access (`hr-goal-backed`) | 15 | 3 | $40,290 |
| HR Leave & Access | Strict contractor access & leave caps (`hr-contractor-tight`) | 22 | 3 | $68,450 |
| Travel & Offsites (Operations) | Q1 travel & offsite policy (`ops-travel-q1`) | 24 | 3 | $53,960 |
| Travel & Offsites | Goal-backed travel & offsites (`ops-goal-travel`) | 23 | 2 | $36,970 |
| Travel & Offsites | Tighter trip & conference caps (`ops-strict-caps`) | 31 | 3 | $56,640 |

Dollar figures are the amounts of changed requests in US dollars; euro requests are never added to them.

## The sample quarter

The built-in procurement quarter holds **48 invented requests** (FIN-101 to FIN-148), labelled "Sample data" everywhere they appear. Its four drafts:

| Draft | Answers changed | Undecided |
|---|---:|---:|
| Q1 2027 spending policy | 21 | 3 |
| Tighter travel and SaaS caps | 17 | 2 |
| Fast track for Support Operations | 20 | 2 |
| Goal-backed spending | 27 | 2 |

**Undecided path.** Switching off Teamwork Graph teams leaves exactly the requests whose answer depends on team membership undecided, and the verifier checks that none of them is decided anyway. Publishing stays blocked until an owner resolves each undecided request.

## What is proven

<details>
<summary><b>Test suite and verifier</b></summary>

- `npm test`: **452** tests (Node test runner), including **18,500** seeded fuzz cases (`test/fuzz.test.mjs`, seed `20261222`).
- `forge lint`: **0 errors, 0 warnings** ("No issues found").
- `npm run verify`: **26** checks passed, including the drafts of all four packs, receipt verification, pinned content hash, tamper detection on one amount and one policy character, and the Teamwork Graph off-switch leaving team-dependent requests undecided.
- `web/src/proof.json`, which the interface reads for its proof wall, is generated from a real run by `node scripts/proof.mjs --runs-on-atlassian`.

</details>

| Claim | How to verify | Source |
|---|---|---|
| Same rule and requests give the same answers | `npm test` (replay and parity tests) | `src/engine/replay-engine.js`, `test/replay.test.mjs` |
| Receipt detects any change to inputs | `npm run verify` | `src/engine/receipt.js`, `test/receipt.test.mjs` |
| Missing team data never decides a request | `npm run verify` | `test/twg.test.mjs` |
| 0 external hosts | Inspect `permissions` in the manifest | `manifest.yml` |
| Runs on Atlassian eligible | `forge deploy` eligibility output | `manifest.yml` |
| Deployed Forge versions | `forge eligibility` per environment | development 4.3.0, production 3.1.0, commit `a83628b` |
| Sample draft results in [Policy packs](#policy-packs) | `npm run verify` | `src/data/q4-finance-ledger.js`, `src/data/policy-packs.js` |

## Run it yourself

```bash
git clone https://github.com/mohamedwael201193/rehearsal.git
cd rehearsal
npm ci
npm ci --prefix web
npm test            # engine, Forge adapters and interface tests
npm run verify      # sample drafts, receipts, graph off-switch
npm run build:web   # hosted demo build in web/dist
```

The engine in `src/engine` is pure and browser-safe: no clock, randomness or network.

## Forge deploy

```bash
npm run build:forge               # builds the interface into static/rehearsal-ui
forge deploy -e development       # or: forge deploy -e production
forge install --site <your-site> --product jira
forge install --site <your-site> --product confluence
```

New scopes need `forge install --upgrade` and approval by an organization admin.

## Architecture

<p align="center"><img src="assets/diagram-architecture.svg" alt="Architecture: Forge surfaces, the Forge Node.js app with adapters, Teamwork Graph client, engine and storage, and the hosted web demo sharing the engine." width="100%"></p>

- `src/engine/`: policy compiler, replay engine, receipt and portable SHA-256.
- `src/forge/`: resolver handlers, Jira and Confluence adapters, Teamwork Graph client, storage.
- `src/data/`: the four policy packs (48 invented requests each) and sample Teamwork Graph links.
- `src/forge/rovo-actions.js`: the four Rovo actions.
- `mcp/server.mjs`: the MCP server.
- `web/`: React interface shared by the Forge app and the hosted demo.
- `scripts/`: `verify.mjs` and `proof.mjs`.
- `test/`: Node test runner suites.
- `.github/workflows/ci.yml`: installs, tests, verifies and builds both targets.

## Judging criteria map

| Criterion | Where to look |
|---|---|
| Technological Implementation | [How it works](#how-it-works), [Architecture](#architecture), [What is proven](#what-is-proven), deterministic engine and receipts |
| Design | [Tour of the product](#tour-of-the-product), [live demo](https://rehearsal-policy.vercel.app) |
| Potential Impact | [The problem](#the-problem), [The weekly habit](#the-weekly-habit) |
| Rovo | [Rovo Agent](#rovo-agent): four read-only actions over the same engine |
| Innovation | Replaying a draft rule on past requests, undecided instead of guessed, Smallest fix |
| Teamwork Graph bonus | [Teamwork Graph](#teamwork-graph): five queries, "Remove this edge", safety rule |

## Roadmap

- Record the demo video.

## Links

[Live web demo](https://rehearsal-policy.vercel.app) · [Source](https://github.com/mohamedwael201193/rehearsal) · [Contracts](docs/CONTRACTS.md) · [Visual identity](docs/VISUAL-IDENTITY-V2.md)

## License

[MIT License](LICENSE) · Copyright (c) 2026 Mohamed Wael

<p align="center"><sub>Rehearsal · Atlassian Forge for Jira and Confluence · Teamwork Graph · Runs on Atlassian</sub></p>
