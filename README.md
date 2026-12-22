<p align="center">
  <a href="https://rehearsal-policy.vercel.app"><img src="assets/rehearsal-banner.svg" alt="Rehearsal: rehearse the rule before you publish it." width="100%"></a>
</p>

<p align="center">
  <a href="https://rehearsal-policy.vercel.app"><img alt="Live web demo" src="https://img.shields.io/badge/Live_web_demo-rehearsal--policy.vercel.app-2563EB?style=for-the-badge&labelColor=0F172A"></a>
  <img alt="Runs on Atlassian: Eligible" src="https://img.shields.io/badge/Runs_on_Atlassian-Eligible-059669?style=for-the-badge&labelColor=0F172A">
  <img alt="0 external hosts" src="https://img.shields.io/badge/External_hosts-0-2563EB?style=for-the-badge&labelColor=0F172A">
  <img alt="Jira, Confluence and Teamwork Graph" src="https://img.shields.io/badge/Jira_%2B_Confluence-Teamwork_Graph-2563EB?style=for-the-badge&labelColor=0F172A">
  <img alt="Tests: 377 of 377 passing" src="https://img.shields.io/badge/Tests-377%2F377-059669?style=for-the-badge&labelColor=0F172A">
  <img alt="Fuzz: 10,500 invariants passing" src="https://img.shields.io/badge/Fuzz-10%2C500%20invariants-2563EB?style=for-the-badge&labelColor=0F172A">
  <img alt="Verify: 16 of 16 checks passing" src="https://img.shields.io/badge/Verify-16%2F16-059669?style=for-the-badge&labelColor=0F172A">
  <img alt="Teamwork Graph: 5 curated queries" src="https://img.shields.io/badge/Teamwork_Graph-5_queries-2563EB?style=for-the-badge&labelColor=0F172A">
</p>

<h3 align="center">Before you publish a new spending rule, run it on last quarter's real requests<br>and see which answers would change.</h3>

<p align="center">
  <b><a href="https://rehearsal-policy.vercel.app">Open the live demo</a></b> &nbsp;·&nbsp;
  <b><a href="#how-it-works">How it works</a></b> &nbsp;·&nbsp;
  <b><a href="#tour-of-the-product">Tour</a></b> &nbsp;·&nbsp;
  <b><a href="#teamwork-graph">Teamwork Graph</a></b> &nbsp;·&nbsp;
  <b><a href="#what-is-proven">Proof</a></b>
</p>

> [!IMPORTANT]
> Rehearsal runs entirely inside Atlassian Forge. The manifest declares no external egress, and `forge deploy` confirmed **Eligible — Runs on Atlassian**. The replay engine is deterministic: the same rule and the same requests always give the same answers, with no model call and no model spend. When a fact is missing, a request stays **undecided** instead of being guessed.

> [!TIP]
> **Install in Jira and Confluence (production):** [judge installation link](https://developer.atlassian.com/console/install/61cb3d9c-49e4-4072-8f75-c5c442b275e7?signature=AYABeAhdgAMM8h9Ggiulv%2F2851cAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucB2YKVmKwjG%2BFGpQxjcz6mVgAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDAzeP9pzST5r7mm%2FRgIBEIA7l1WgmN%2FoOgtV%2BLOYt7aAVippcrcRPO23rYMQddyI3fOLi%2Fv4dQZAaVi0wSVHiytxOzhfcAUDwUMahXYAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgH1iZg5t7qtk7ILwF3nZCz2AAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMa9RduWvOxY%2BKJEifAgEQgDviaZhYicx2TXfI6%2FY%2FObM9a6QqW4NGK6RzOcU704nXwiIIlWRSwIgcA%2F444iMbDBi4L5%2FXfM3wDfuSbAAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAbZ8zGERrBG8fAELUwd1s0EAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAy0OsxFSI4IL2qEzjUCARCAOwsqHNO81HLAJU9kCCXoTiIWyLj56PybTj5%2FhP9v77nVg2jHtmpAcUsCHDYlCh%2FygKOVUiwdYtMOu4tiAgAAAAAMAAAQAAAAAAAAAAAAAAAAAG%2FtrwL2i4GLl%2BBcxHoQkML%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADIqH%2Bq9uPMqwaqbb7rtHX8pJEu8ygUK16aLdgNZCH1FzYPS3Y7BcUqOa%2FX20qgVMabtw5atf2jZLeD6KUfoPYt6qwI%3D&product=jira&product=confluence)

> Try it without installing anything: open the [live web demo](https://rehearsal-policy.vercel.app), pick the **Q1 2027 spending policy** draft, and watch past requests move to new answers. To verify the engine locally: `npm ci && npm test && npm run verify`.

**See it** &nbsp; [The problem](#the-problem) · [How it works](#how-it-works) · [Tour of the product](#tour-of-the-product) · [Live run](#live-run-on-the-sample-quarter)

**Trust it** &nbsp; [Teamwork Graph](#teamwork-graph) · [Trust model](#trust-model) · [What is real, what is sample](#what-is-real-what-is-sample) · [What is proven](#what-is-proven)

**Use it** &nbsp; [Run it yourself](#run-it-yourself) · [Forge deploy](#forge-deploy) · [Architecture](#architecture) · [Judging map](#judging-criteria-map)

---

## The problem

Finance, operations, procurement, marketing and HR teams change spending rules a few times a year: a new approval limit, a tighter travel cap, a vendor rule. The rule is written in Confluence, announced, and only then does anyone find out what it does to real requests. Approvers discover surprises one ticket at a time, and the people who wrote the rule cannot see in advance which past decisions it would reverse.

### Why native Jira, Confluence and Jira Service Management don't solve this

| Native option | What it does | What it cannot do |
|---|---|---|
| Jira workflow conditions, validators and approvals | Enforce a rule on requests **from now on** | Show what a **draft** rule would have done to requests already decided |
| Jira Automation rules | Route or flag new issues by field values | Replay a plain-English policy text against history, or explain which sentence decided each request |
| Confluence policy pages | Store and announce the rule | Test the wording, flag sentences it cannot read, or list requests the announcement misses |
| JQL filters and dashboards | Count requests by field | Compare two rule versions request by request, or separate "would change" from "cannot decide" |

Rehearsal fills that gap: it compiles the draft rule, replays it on past purchase requests, and shows every answer that would change, every request it cannot decide, and the dollars affected, before the rule is published.

**Who uses it:** the finance or operations lead who owns the spending policy, the approvers who apply it, and the team leads whose requests it changes.

---

## How it works

<p align="center"><img src="assets/diagram-sequence.svg" alt="How Rehearsal works: the policy owner drafts a rule, the compiler reads it, Teamwork Graph supplies facts, the replay engine compares answers, and the rule is published to Confluence with a SHA-256 receipt." width="100%"></p>

<sub>The compiler keeps a source span for every clause, so each answer can point to the sentence that decided it. The receipt digest covers the rule text and the request inputs.</sub>

---

## Tour of the product

Screenshots are from the current interface build (desktop at 1440 px, phone at 390 px, Forge shell at 1280 px), running on the 48-request sample quarter. The current suite is **377 of 377** tests, including **10,500 seeded deterministic fuzz cases**, as recorded in `web/src/proof.json`. The hero screenshots (desktop and phone) show "377/377 tests passing".

### 1 · Open mid-replay

<table>
<tr>
<td width="72%"><img src="docs/screenshots/01-hero-desktop.png" alt="Rehearsal hero: isometric replay machine showing 48 requests, 21 answers changing, 6 teams from Teamwork Graph"></td>
<td width="28%" valign="top"><img src="docs/screenshots/05-mobile-view.png" alt="Rehearsal hero on a 390 px phone"><br><sub>390 px</sub></td>
</tr>
</table>

The hero opens in the middle of a replay: 48 past requests as cubes, coloured by how their answer moved (loosened, tightened, refused) with undecided shown as a ring with "?". The cards state the draft, the request range, the Teamwork Graph teams and **21 answers change, 3 still undecided**.

### 2 · The quarter in four figures

<img src="docs/screenshots/02-stage-and-features.png" alt="Counter stage with 21/48, dollars affected, people the announcement misses, 0 external hosts, Runs on Atlassian Eligible; compiler and announcement diagrams; role tabs" width="100%">

The obsidian counter stage shows **21/48** past requests that would get a different answer, the dollars affected, the people the announcement would miss, **0** external hosts and Runs on Atlassian **Eligible**. Below it, the compiler shows each word mapped to a rule field, the announcement diagram shows who is missed, and role tabs show the same replay for Finance, Marketing, Support operations and Legal and procurement.

### 3 · Edit the rule and watch the score

<img src="docs/screenshots/03-dashboard-interactive.png" alt="Interactive dashboard: playback strip, Finance queue, dollar impact, rule sentences with toggles, and the score of answers by outcome" width="100%">

The dashboard plays the replay request by request. Each sentence of the rule has a switch, and amounts and team names are editable inline with undo and redo. The score places every request on the line of its answer; a changed request keeps a stem back to its old line, so the direction of each change is visible.

### 4 · Walk the story, leave with a receipt

<img src="docs/screenshots/04-story-and-receipt.png" alt="Scroll story in four steps and the receipt printer with a SHA-256 digest" width="100%">

The scroll story moves forwards and backwards through draft, replay, the undecided audience and the receipt. The receipt printer records the rule, the counts, the changed answers and a SHA-256 digest that anyone can recompute from the same inputs.

### 5 · Inside Jira

<img src="docs/screenshots/06-forge-jira-shell.png" alt="Rehearsal inside Jira with Workspace, Teams and Graph, Receipt and Proof, and Jira and Setup sections; undecided requests FIN-143 to FIN-145 wait for an owner decision" width="100%">

Inside Jira, Rehearsal has a navigation shell: Workspace, Teams & Graph, Receipt & Proof, and Jira & Setup. When the draft leaves requests undecided, publishing waits until an owner chooses an answer for each one (here FIN-143 to FIN-145). On an empty site, **Create sample purchase requests in Jira** creates requests so a judge can run the flow without preparing data.

---

## Live run on the sample quarter

The built-in sample quarter holds **48 invented requests** (FIN-101 to FIN-148), labelled "Sample data" everywhere they appear. `npm run verify` replays the four sample drafts:

| Draft | Answers changed | Undecided |
|---|---:|---:|
| Q1 2027 spending policy | 21 | 3 |
| Tighter travel and SaaS caps | 17 | 2 |
| Fast track for Support Operations | 20 | 2 |
| Goal-backed spending | 27 | 2 |

**Undecided path.** Switching off Teamwork Graph teams leaves exactly the requests whose answer depends on team membership undecided, and the verifier checks that none of them is decided anyway. Publishing stays blocked until an owner resolves each undecided request.

**Honest limits of these runs**
- The sample quarter is invented, not a customer's data.
- Live Jira requests need a usable amount; requests without one are reported as missing an amount, not decided.
- Live Teamwork Graph results depend on the site: a new site may have no teams or goals, and a missing graph scope returns empty results rather than an error.

---

## Teamwork Graph

<p align="center"><img src="assets/diagram-twg.svg" alt="Teamwork Graph edges feeding the replay engine, the Remove this edge check, Smallest fix, the issue Rule check and the receipt." width="100%"></p>

| Edge | Question it answers | What it changes |
|---|---|---|
| `atlassianUserInTeams` | Which teams is the requester in? | Team-specific sentences, such as "Support requests up to $1,000 are auto-approved" |
| `jiraWorkItemGoals` | Is the request linked to a goal? | Goal sentences, such as "not linked to a goal needs VP approval" |
| `atlassianTeamMembers` | Who is on the named team? | Settles requests that depend on a team's roster |
| `atlassianTeamsBySpace` | Which teams own this space? | Shows affected teams the announcement would miss |
| `atlassianGoalUpdates` | What is the latest health of each linked goal? | Shows on track, at risk or off track next to the goal links (context only; it never changes an answer) |

**Measured graph impact.** On the Goal-backed spending draft and the 48-request sample quarter, the same engine counts undecided requests as the edges are removed: **2** with the full graph, **6** without the team edges, **21** without the goal links, and **23** without the graph (**2 → 6 → 21 → 23**).

**Remove this edge.** Replaying without one edge shows how many answers become undecided. If removing an edge changes nothing, the graph would be decoration; the count shows whether it is.

**Safety rule.** A missing graph scope returns empty results silently. Rehearsal treats "no goal" or "not in team" as false only when the edge returned data elsewhere in the run or the roster was fully paged; otherwise the fact stays unknown and the request stays undecided.

**Weekly drift operating loop.** Business teams use Rehearsal every week, not just during quarterly policy rewrites. A live Jira trigger (`avi:jira:created:issue`, `avi:jira:updated:issue`) checks each new or updated request against the published rule, the `jira:issueContext` panel (`Rule check`) displays the verdict and deciding sentence on the ticket, and the optional `jira:workflowValidator` (`rehearsal-policy-gate`) blocks unapproved transitions. At the top of the workspace, the **Weekly Drift Monitor** tracks how many requests drifted this week, their dollar exposure, and offers a one-click **Rehearse a fix for this week's drift** action that jumps straight to the largest drifting request and opens deterministic Smallest Fix suggestions. Event triggers have no signed-in user, so they never query the graph; graph-dependent checks resolve when a person opens the issue using their own access.

**Multi-department Business Policy Packs.** One click in the workspace switches both the 48-request Q4 ledger and the plain-English policy drafts across four Business Team domains — all running through the exact same deterministic compiler, 3-valued logic, 5 Teamwork Graph queries, live edge ablation, Smallest Fix, and SHA-256 receipt:

| Business Team Pack | Department | Requests | Default Draft Flips | Goal-Backed Graph Ablation (Undecided) |
|---|---|---:|---:|---|
| **Procurement & Spending** (default) | Finance | 48 | 21 / 48 ($40,621) | **2 → 6 → 21 → 23** |
| **Sales Discounts** | RevOps | 48 | 16 / 48 ($48,990) | **3 → 16 → 29 → 33** |
| **Travel & Offsites** | Operations | 48 | 17 / 48 ($50,160) | **3 → 9 → 20 → 23** |
| **HR Leave & Access** | People Ops | 48 | 15 / 48 ($47,670) | **3 → 10 → 16 → 20** |

**Smallest fix.** Given a goal (fewer undecided, fewer Finance reviews, no new refusals), Rehearsal tests real edits, such as moving one threshold to a nearby request amount, switching off one sentence or changing one team, and offers the least disruptive ones, worded as "Best of N edits tested".

**Workflow Gate (Optional).** The manifest declares **6 Forge modules**. The sixth, `jira:workflowValidator` (`rehearsal-policy-gate`, shown to admins as "Rehearsal spending policy gate"), can be attached by a Jira administrator to any company-managed transition, such as Approve. It checks the issue against the active published rule with the same deterministic engine. It blocks requests the rule refuses, sends to VP approval or sends to Finance review, unless the issue carries the `rehearsal-approved` or `finance-approved` label. It lets everything else through: auto-approved requests, requests whose answer depends on team or goal data, and every transition while no rule is published. The gate runs as the app and never reads Teamwork Graph. The **Jira & Setup** section shows the gate, the rule it enforces and the bypass label.

All five curated queries, "Remove this edge", the issue Rule check with the "This week" drift strip, and Smallest fix are live in the current build. The manifest declares **13 scopes** and **0 external egress hosts**, and the app is **Runs on Atlassian Eligible**. The issue panel is `jira:issueContext`; the `trigger` listens for `avi:jira:created:issue` and `avi:jira:updated:issue`.

---

## Trust model

| What holds | Residual risk / limits |
|---|---|
| Deterministic compiler and replay: same inputs, same answers | The compiler only applies sentences it can read; unreadable sentences are flagged, not interpreted |
| Missing facts produce **undecided**, never a guessed answer | Live data quality: requests without amounts or teams stay undecided until completed |
| SHA-256 receipt over the rule text and request inputs; changing one amount or one character fails verification | A hash proves the receipt matches its inputs; it does not prove who ran it or that the inputs were true |
| No external egress in the manifest; Runs on Atlassian eligible | Graph reads run as the viewing user and follow that user's permissions |
| Graph calls run `asUser`; event triggers never read the graph | Empty graph on a new site falls back to labelled sample graph data or manual team overrides |

## What is real, what is sample

| Real and live | Sample or simulated |
|---|---|
| Forge app in Jira and Confluence, reading Jira requests and Teamwork Graph as the user | The 48-request Q4 sample quarter (invented, labelled "Sample data") |
| Publishing the rule and receipt to a Confluence page | Publishing in the hosted web demo, which sends nothing to Confluence |
| Deterministic engine shared by the Forge app and the web demo | Labelled sample graph data when the site has no teams or goals |
| [Hosted web demo](https://rehearsal-policy.vercel.app) serving the built interface | |

### Verified live on `burnrate.atlassian.net`
- **Confluence publish:** publishing the rule with its receipt succeeded; the published page (`983041`) carries the receipt SHA-256 `116ad62e…`.
- **Workflow gate:** `rehearsal-policy-gate` (`jira:workflowValidator`) is attached to the `Done` transition (ID 41) of project `BURN`. Moving `BURN-4` to Done was blocked with: `Blocked by Rehearsal policy (published rule starting "Gift cards are always refused."): Needs VP approval — Requests over $10,000 need VP approval.. Receipt: c2138db05c.`
- **Teams:** `atlassianUserInTeams` read the real `Finance` and `Operations` teams on this site.
- **Goals (Teamwork Graph, live):** Atlassian Goals is enabled on this site, with `GLECYPQP-1` ("Q1 Margin Discipline") linked to `BURN-1` and `GLECYPQP-2` ("Enterprise Expansion") linked to `BURN-2` and `BURN-3`. `BURN-1`, `BURN-2` and `BURN-3` carry the `purchase-request` label, so the default Jira search (`labels in ("purchase-request", "purchase")`) returns all three. With those three issues loaded, the app showed `Jira live · 3 requests` and badged both **Team membership** (`Finance`, `Operations`) and **Goal links** (`GLECYPQP-1` On track, `GLECYPQP-2` At risk) as **Live**, with no Sample badge. `BURN-1`, `BURN-2` and `BURN-3` are existing site issues with no dollar amount, so they are reported as missing an amount rather than decided, and the `2 → 6 → 21 → 23` ablation still runs on the 48-request Q4 sample ledger.

### Not proven live
- The space edge (`atlassianTeamsBySpace`) returned no teams on this site, because no teams are linked to the space; the app labels it "Empty · No space teams linked".

### Not done yet
- Demo video.

---

## What is proven

<details>
<summary><b>Test suite and verifier</b></summary>

- `npm test`: **377 of 377 tests passed** (Node test runner), including **10,500 seeded deterministic property/fuzz cases** (`test/fuzz.test.mjs`, seed `20261222`) verifying zero exceptions/NaN verdicts, strict determinism and SHA-256 receipt parity, Teamwork Graph ablation monotonicity, Smallest Fix whole-dollar soundness, and 100% workflow validator consistency.
- `forge lint`: **0 errors, 0 warnings** ("No issues found").
- `npm run verify`: **16 of 16 checks passed**, including the four sample drafts above, receipt verification, pinned content hash, tamper detection on one amount and one policy character, and the Teamwork Graph off-switch leaving team-dependent requests undecided.
- `web/src/proof.json`, which the interface reads for its proof wall, records `tests: 377/377`, `fuzz: 10,500/10,500`, `policyPacks: 4`, `verify: 16/16`, `externalHosts: 0` and `runsOnAtlassian: true`, generated by `node scripts/proof.mjs --runs-on-atlassian`.

</details>

| Claim | How to verify | Source |
|---|---|---|
| Same rule and requests give the same answers | `npm test` (replay and parity tests) | `src/engine/replay-engine.js`, `test/replay.test.mjs` |
| Receipt detects any change to inputs | `npm run verify` | `src/engine/receipt.js`, `test/receipt.test.mjs` |
| Missing team data never decides a request | `npm run verify` | `test/twg.test.mjs` |
| 0 external hosts | Inspect `permissions` in the manifest | `manifest.yml` |
| Runs on Atlassian eligible | `forge deploy` eligibility output | `manifest.yml` |
| Deployed Forge versions | `forge eligibility` per environment | development `3.6.0`, production `2.6.0`, both eligible, 0 external egress hosts, 13 scopes, 6 modules, no model calls |
| Sample draft results (21/3, 17/2, 20/2, 27/2) | `npm run verify` | `src/data/q4-finance-ledger.js` |

---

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

New Teamwork Graph scopes need `forge install --upgrade` and approval by an organization admin.

## Architecture

<p align="center"><img src="assets/diagram-architecture.svg" alt="Architecture: Forge surfaces, the Forge Node.js app with adapters, Teamwork Graph client, engine and storage, and the hosted web demo sharing the engine." width="100%"></p>

- `src/engine/`: policy compiler, replay engine, receipt and portable SHA-256.
- `src/forge/`: resolver handlers, Jira and Confluence adapters, Teamwork Graph client, storage.
- `src/data/`: the 4 multi-department Business Policy Packs (48 requests each) and sample Teamwork Graph links.
- `web/`: React interface shared by the Forge app and the hosted demo.
- `scripts/`: `verify.mjs` and `proof.mjs`.
- `test/`: Node test runner suites.
- `.github/workflows/ci.yml`: installs, tests, verifies and builds both targets.

---

## Judging criteria map

| Criterion | Where to look |
|---|---|
| Technological Implementation | [How it works](#how-it-works), [Architecture](#architecture), [What is proven](#what-is-proven), deterministic engine and receipts |
| Design | [Tour of the product](#tour-of-the-product), [live demo](https://rehearsal-policy.vercel.app) |
| Potential Impact | [The problem](#the-problem), weekly drift in [Teamwork Graph](#teamwork-graph) |
| Innovation | Replaying a draft rule on past requests, undecided instead of guessed, Smallest fix |
| Teamwork Graph bonus | [Teamwork Graph](#teamwork-graph): edges, "Remove this edge", safety rule |

## Roadmap

- Record the demo video.

## Links

[Live web demo](https://rehearsal-policy.vercel.app) · [Source](https://github.com/mohamedwael201193/rehearsal) · [Contracts](docs/CONTRACTS.md) · [Visual identity](docs/VISUAL-IDENTITY-V2.md)

## License

[MIT License](LICENSE) · Copyright (c) 2026 Mohamed Wael

<p align="center"><sub>Rehearsal · Atlassian Forge for Jira and Confluence · Teamwork Graph · Runs on Atlassian</sub></p>
