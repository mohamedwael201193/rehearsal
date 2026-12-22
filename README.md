<p align="center">
  <a href="https://rehearsal-policy.vercel.app"><img src="assets/rehearsal-banner.svg" alt="Rehearsal: rehearse the rule before you publish it." width="100%"></a>
</p>

<p align="center">
  <a href="https://rehearsal-policy.vercel.app"><img alt="Live web demo" src="https://img.shields.io/badge/Live_web_demo-rehearsal--policy.vercel.app-2563EB?style=for-the-badge&labelColor=0F172A"></a>
  <img alt="Runs on Atlassian: Eligible" src="https://img.shields.io/badge/Runs_on_Atlassian-Eligible-059669?style=for-the-badge&labelColor=0F172A">
  <img alt="0 external hosts" src="https://img.shields.io/badge/External_hosts-0-2563EB?style=for-the-badge&labelColor=0F172A">
  <img alt="Jira, Confluence and Teamwork Graph" src="https://img.shields.io/badge/Jira_%2B_Confluence-Teamwork_Graph-2563EB?style=for-the-badge&labelColor=0F172A">
  <img alt="Tests: 422 passing" src="https://img.shields.io/badge/Tests-422_passing-059669?style=for-the-badge&labelColor=0F172A">
  <img alt="Fuzz: 15,500 cases passing" src="https://img.shields.io/badge/Fuzz-15,500_cases-2563EB?style=for-the-badge&labelColor=0F172A">
  <img alt="Verify: 26 checks passing" src="https://img.shields.io/badge/Verify-26_checks-059669?style=for-the-badge&labelColor=0F172A">
  <img alt="Teamwork Graph: 5 curated queries" src="https://img.shields.io/badge/Teamwork_Graph-5_queries-2563EB?style=for-the-badge&labelColor=0F172A">
</p>

<h3 align="center">Before you publish a new spending rule, run it on last quarter's real requests<br>and see which answers would change.</h3>

**What Rehearsal is.** Rehearsal rehearses a written business rule against past Jira requests before the rule is published in Confluence. You write the rule in plain English; it shows which past requests would get a different answer, which cannot be decided and why, and which sentence decided each one.

<p align="center">
  <b><a href="https://rehearsal-policy.vercel.app">Open the live demo</a></b> &nbsp;·&nbsp;
  <b><a href="#how-it-works">How it works</a></b> &nbsp;·&nbsp;
  <b><a href="#tour-of-the-product">Tour</a></b> &nbsp;·&nbsp;
  <b><a href="#rovo-agent">Rovo Agent</a></b> &nbsp;·&nbsp;
  <b><a href="#teamwork-graph">Teamwork Graph</a></b> &nbsp;·&nbsp;
  <b><a href="#what-is-proven">Proof</a></b>
</p>

> [!IMPORTANT]
> Rehearsal runs entirely inside Atlassian Forge. The manifest declares no external egress, and `forge deploy` confirmed **Eligible — Runs on Atlassian**. The replay engine is deterministic: the same rule and the same requests always give the same answers, and the engine makes no model call. The Rovo agent picks an action and words the reply; every number comes from the engine. When a fact is missing, a request stays **undecided** instead of being guessed.

> [!TIP]
> **Install in Jira and Confluence (production):** [judge installation link](https://developer.atlassian.com/console/install/61cb3d9c-49e4-4072-8f75-c5c442b275e7?signature=AYABeAhdgAMM8h9Ggiulv%2F2851cAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucB2YKVmKwjG%2BFGpQxjcz6mVgAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDAzeP9pzST5r7mm%2FRgIBEIA7l1WgmN%2FoOgtV%2BLOYt7aAVippcrcRPO23rYMQddyI3fOLi%2Fv4dQZAaVi0wSVHiytxOzhfcAUDwUMahXYAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgH1iZg5t7qtk7ILwF3nZCz2AAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMa9RduWvOxY%2BKJEifAgEQgDviaZhYicx2TXfI6%2FY%2FObM9a6QqW4NGK6RzOcU704nXwiIIlWRSwIgcA%2F444iMbDBi4L5%2FXfM3wDfuSbAAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAbZ8zGERrBG8fAELUwd1s0EAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAy0OsxFSI4IL2qEzjUCARCAOwsqHNO81HLAJU9kCCXoTiIWyLj56PybTj5%2FhP9v77nVg2jHtmpAcUsCHDYlCh%2FygKOVUiwdYtMOu4tiAgAAAAAMAAAQAAAAAAAAAAAAAAAAAG%2FtrwL2i4GLl%2BBcxHoQkML%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADIqH%2Bq9uPMqwaqbb7rtHX8pJEu8ygUK16aLdgNZCH1FzYPS3Y7BcUqOa%2FX20qgVMabtw5atf2jZLeD6KUfoPYt6qwI%3D&product=jira&product=confluence)

> Development (4.1.0) and production (3.0.0) run the same code.

> Try it without installing anything: open the [live web demo](https://rehearsal-policy.vercel.app), pick the **Q1 2027 spending policy** draft, and watch past requests move to new answers. To verify the engine locally: `npm ci && npm test && npm run verify`.

**See it** &nbsp; [The problem](#the-problem) · [How it works](#how-it-works) · [Rule wording](#rule-wording) · [Tour of the product](#tour-of-the-product) · [Rovo Agent](#rovo-agent) · [Policy packs](#policy-packs) · [Live Jira check](#live-jira-check)

**Trust it** &nbsp; [Teamwork Graph](#teamwork-graph) · [Scopes](#scopes) · [Trust model](#trust-model) · [What is real, what is sample](#what-is-real-what-is-sample) · [What is proven](#what-is-proven) · [Known limits](#known-limits)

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

## Rule wording

Every word in a sentence must be understood, otherwise the sentence is reported as **not understood** and is not applied. Write one rule per sentence.

| Unit or condition | Supported wording (examples) | How it is read |
|---|---|---|
| US dollars | "Requests over $5,000 need VP approval." | `$` and bare numbers are USD |
| Percent | "Discounts over 15% need VP approval." | Only for discounts and deals |
| Days | "Leave over 10 days needs Manager approval." | Only for leave, travel, offsites, training and events |
| Euros | "Events over €2,000 need CFO approval." (also `EUR 2000`) | Compared with euro requests only. **No exchange rates**: a request in another currency is undecided |
| Per person | "Travel up to $150 per person is auto-approved." (also "per head") | Amount divided by attendees; with no head count the request is undecided |
| CFO, VP Sales | "Discounts over 20% need VP Sales approval." | Same review tier as **VP approval**, with the approver named |
| Manager, Ops Lead | "Offsites over $150 per person need Ops Lead approval." | First-line review, the same tier as **Finance review**, with the approver named |
| Goal health | "linked to an on-track goal", "at-risk goal", "off-track goal" | Read from the goal's latest update; an unreadable update leaves the request undecided |

**Deliberately reported as not understood** (examples, each checked against the compiler):

| Wording | Why |
|---|---|
| "Leave over 2 weeks …", "over 3 months", "10 business days" | Only calendar-neutral "days" is a time unit |
| "Requests over £500 …", "500 GBP" | Only USD and EUR rules |
| "Software over $500 per month …", "per trip" | Only "per person" (and the implied per request) |
| "Discounts over 15% or over $5,000 …" | "Either of two limits" cannot be one rule; write two sentences |
| "over $500 and under €900" | One sentence cannot mix currencies |
| "… need Director approval" | Unknown approver |
| "over 5 points", "usually need VP approval" | Vague or unsupported wording |
| "Hardware over 10 days …", "Software over 15% …" | The unit does not fit the thing being bought |

---

## Tour of the product

Screenshots are from the current interface build (desktop at 1440 px, phone at 390 px, Forge shell at 1280 px), running on the 48-request sample quarter. The screenshots were captured from an earlier build, so on-screen test counts can be older than this text. The current suite has **422** tests, including **15,500** seeded deterministic fuzz cases.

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

### 5 · Inside Jira

<img src="docs/screenshots/06-forge-jira-shell.png" alt="Jira app interface, shown with sample data: the Jira and Setup section with the request source, the Ask Rovo note and the optional workflow gate" width="100%">

<sub>Jira app interface, shown with sample data.</sub>

Inside Jira, Rehearsal has a navigation shell: Workspace, Teams & Graph, Receipt & Proof, and Jira & Setup. When the draft leaves requests undecided, publishing waits until an owner chooses an answer for each one (the top bar counts them). On an empty site, **Create sample purchase requests in Jira** creates requests so a judge can run the flow without preparing data.

---

## Rovo Agent

**Rehearsal Policy Advisor** (`rovo:agent`, key `rehearsal-policy-agent`) has three actions. All are read-only (`actionVerb: GET`), read as the person asking, and return numbers from the deterministic engine, not from the agent. The agent cannot publish a rule, approve a request or change an issue.

| Action | Inputs | Returns | Example prompt |
|---|---|---|---|
| **Rehearse a policy draft** (`rehearse-policy-draft`) | `policyText` (required, the draft as written, up to 10,000 characters); `projectKey`, `announcementTeam` (optional) | Answers by outcome; changed count, US dollars and direction; up to 10 largest changes with before, after and deciding sentence; undecided count with missing facts; sentences not understood; a suggested smallest fix; teams the announcement misses (when a team is given); warnings | "Rehearse: Requests over $5,000 need VP approval. Everything else goes to Finance." |
| **Check an issue against policy** (`check-issue-policy`) | `issueKey` (optional on an issue page) | For the **published** rule: verdict, approver, deciding sentence, missing facts, requester teams, linked goals and their health, publish time. With no published rule it says so | "Does this issue pass the published spending rule?" |
| **Measure Teamwork Graph impact** (`ablate-teamwork-graph`) | `policyText` (optional; otherwise the published rule, otherwise the sample Goal-backed draft) | Undecided count with the full graph, without teams, without goals, without goal health and without the graph; lookup status | "How many answers depend on teams, goals and goal health?" |

If Jira answers and holds no purchase requests, the rehearse and ablation actions use the 48 invented sample requests and say so in the result. A failed Jira search is reported as an error, never replaced with sample data.

---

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

## Live run on the sample quarter

The built-in procurement quarter holds **48 invented requests** (FIN-101 to FIN-148), labelled "Sample data" everywhere they appear. Its four drafts:

| Draft | Answers changed | Undecided |
|---|---:|---:|
| Q1 2027 spending policy | 21 | 3 |
| Tighter travel and SaaS caps | 17 | 2 |
| Fast track for Support Operations | 20 | 2 |
| Goal-backed spending | 27 | 2 |

**Undecided path.** Switching off Teamwork Graph teams leaves exactly the requests whose answer depends on team membership undecided, and the verifier checks that none of them is decided anyway. Publishing stays blocked until an owner resolves each undecided request.

## Live Jira check

The owner's test site `burnrate.atlassian.net` holds **10 demonstration requests, BURN-5 to BURN-14**, created for this purpose.

- The app's Jira adapter read all **10 of 10**.
- Replaying the default draft changes **7 of 10** answers, **$34,200** (3 tightened, 3 loosened, 1 newly refused, 3 unchanged, none undecided).

**How it was checked:** a Jira REST read through the app's own adapter, then the engine, run from a script outside Forge. Team facts came from the Teams REST API (`Finance`, `Operations`). This is not a screenshot of the app, and no Teamwork Graph query is part of this result.

---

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

**Weekly drift operating loop.** Business teams use Rehearsal every week, not just during quarterly policy rewrites. A live Jira trigger (`avi:jira:created:issue`, `avi:jira:updated:issue`) checks each new or updated request against the published rule, the `jira:issueContext` panel (`Rule check`) displays the verdict and deciding sentence on the ticket, and the optional `jira:workflowValidator` (`rehearsal-policy-gate`) blocks unapproved transitions. At the top of the workspace, the **Weekly Drift Monitor** tracks how many requests drifted this week, their dollar exposure, and offers a one-click **Rehearse a fix for this week's drift** action that jumps straight to the largest drifting request and opens deterministic Smallest Fix suggestions. Event triggers have no signed-in user, so they never query the graph; graph-dependent checks resolve when a person opens the issue using their own access.

**Smallest fix.** Given a goal (fewer undecided, fewer Finance reviews, no new refusals), Rehearsal tests real edits, such as moving one threshold to a nearby request amount, switching off one sentence or changing one team, and offers the least disruptive ones, worded as "Best of N edits tested".

**Workflow Gate (Optional).** The `jira:workflowValidator` module (`rehearsal-policy-gate`, shown to admins as "Rehearsal spending policy gate") can be attached by a Jira administrator to any company-managed transition, such as Approve. It checks the issue against the active published rule with the same deterministic engine. It blocks requests the rule refuses or sends to a review tier (VP, CFO, VP Sales, Finance, Manager, Ops Lead), unless the issue carries the `rehearsal-approved` or `finance-approved` label. It lets everything else through: auto-approved requests, requests whose answer depends on team or goal data, every transition while no rule is published, and every transition when the published rule has a sentence that cannot be read. The gate runs as the app and never reads Teamwork Graph. The **Jira & Setup** section shows the gate, the rule it enforces and the bypass label.

The manifest declares these surfaces: `jira:globalPage`, `jira:issueContext` (`Rule check`), `confluence:globalPage`, `confluence:contentBylineItem`, `jira:workflowValidator`, `trigger` (issue created and updated), and `rovo:agent` with three `action` modules.

---

## Scopes

All 13 scopes in `manifest.yml`, with no external egress permission.

| Scope | Why it is needed |
|---|---|
| `storage:app` | Store the published rule, drift records, team overrides, the short-lived team cache and rehearsal records |
| `read:jira-work` | Read purchase request issues, projects, fields and issue types |
| `write:jira-work` | Create the sample purchase requests in Jira, only after the user confirms |
| `read:jira-user` | Show requester and approver names, find assignable users and check the viewer's permissions |
| `read:graph:user:atlassian` | Read users in Teamwork Graph team queries |
| `read:graph:team:atlassian` | Read teams and team members |
| `read:graph:issue:jira` | Start the goal-link query from a Jira issue |
| `read:graph:goal:atlassian` | Read the goals linked to a request |
| `read:graph:goal-update:atlassian` | Read goal health. Required because a query lacking a scope returns success with nothing in it |
| `read:graph:space:confluence` | Read the teams linked to the announcement space |
| `read:page:confluence` | Read the published rule page |
| `write:page:confluence` | Publish the rule and receipt |
| `read:space:confluence` | List spaces to publish into |

---

## Trust model

| What holds | Residual risk / limits |
|---|---|
| Deterministic compiler and replay: same inputs, same answers | The compiler only applies sentences it can read; unreadable sentences are flagged, not interpreted |
| Missing facts produce **undecided**, never a guessed answer | Live data quality: requests without amounts or teams stay undecided until completed |
| SHA-256 receipt over the rule text and request inputs; changing one amount or one character fails verification | A hash proves the receipt matches its inputs; it does not prove who ran it or that the inputs were true |
| No external egress in the manifest; Runs on Atlassian eligible | Graph reads run as the viewing user and follow that user's permissions |
| Graph calls run `asUser`; event triggers never read the graph | Empty graph on a new site falls back to labelled sample graph data or manual team overrides |
| The Rovo actions are read-only and return engine results | The agent words the reply; check figures against the workspace when it matters |

## What is real, what is sample

| Real and live | Sample or simulated |
|---|---|
| Forge app in Jira and Confluence, reading Jira requests and Teamwork Graph as the user | The four packs of 48 invented requests (labelled "Sample data") |
| Publishing the rule and receipt to a Confluence page | Publishing in the hosted web demo, which sends nothing to Confluence |
| Deterministic engine shared by the Forge app and the web demo | Labelled sample graph data when the site has no teams or goals |
| [Hosted web demo](https://rehearsal-policy.vercel.app) serving the built interface | |

### Recorded earlier on `burnrate.atlassian.net`
These observations were made on an earlier build and were not repeated for the current one.
- **Confluence publish:** publishing the rule with its receipt succeeded; the published page (`983041`) carries the receipt SHA-256 `116ad62e…`.
- **Workflow gate:** `rehearsal-policy-gate` was attached to the `Done` transition (ID 41) of project `BURN`. Moving `BURN-4` to Done was blocked with: `Blocked by Rehearsal policy (published rule starting "Gift cards are always refused."): Needs VP approval — Requests over $10,000 need VP approval.. Receipt: c2138db05c.`
- **Teams:** `atlassianUserInTeams` read the real `Finance` and `Operations` teams.
- **Goals:** with `GLECYPQP-1` ("Q1 Margin Discipline") linked to `BURN-1`, and `GLECYPQP-2` ("Enterprise Expansion") linked to `BURN-2` and `BURN-3`, the app showed `GLECYPQP-1` as On track and `GLECYPQP-2` as At risk, and badged team membership and goal links as **Live**. Those three issues have no dollar amount, so they were reported as missing an amount, not decided.
- **Space teams:** `atlassianTeamsBySpace` returned no teams, because none are linked to the space; the app labels it "Empty · No space teams linked".

---

## Known limits

- All sample figures come from invented requests. They do not describe any customer.
- Rules are English only, in the supported wording above. Anything else is reported, not applied.
- USD and EUR rules only, with no exchange rates.
- Live requests need the facts a rule asks for. A missing amount, percentage, day count or head count leaves the request undecided.
- One Jira read covers at most 300 issues; a longer result is marked as cut off.
- Teamwork Graph results depend on the site and the viewer's permissions. A new site may have no teams or goals. Lookups are time and count limited (for example, rosters of the first 6 teams found, health of up to 40 goals); what is not read stays unknown.
- The workflow gate and the issue trigger never read the graph. The gate is fail-open: it blocks only clear violations.
- Not observed live: Teamwork Graph results for BURN-5 to BURN-14, a space with linked teams, goal health changing an answer on live data, and a Rovo chat session. The Rovo actions are covered by automated tests.
- There is no demo video yet.

---

## What is proven

<details>
<summary><b>Test suite and verifier</b></summary>

- `npm test`: **422** tests passed (Node test runner), including **15,500** seeded deterministic property/fuzz cases (`test/fuzz.test.mjs`, seed `20261222`) verifying zero exceptions/NaN verdicts, strict determinism and SHA-256 receipt parity, Teamwork Graph ablation monotonicity, Smallest Fix whole-dollar soundness, and 100% workflow validator consistency.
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
| Deployed Forge versions | `forge eligibility` per environment | development 4.1.0, production 3.0.0 |
| Sample draft results in [Policy packs](#policy-packs) | `npm run verify` | `src/data/q4-finance-ledger.js`, `src/data/policy-packs.js` |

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

New scopes need `forge install --upgrade` and approval by an organization admin.

## Architecture

<p align="center"><img src="assets/diagram-architecture.svg" alt="Architecture: Forge surfaces, the Forge Node.js app with adapters, Teamwork Graph client, engine and storage, and the hosted web demo sharing the engine." width="100%"></p>

- `src/engine/`: policy compiler, replay engine, receipt and portable SHA-256.
- `src/forge/`: resolver handlers, Jira and Confluence adapters, Teamwork Graph client, storage.
- `src/data/`: the four policy packs (48 invented requests each) and sample Teamwork Graph links.
- `src/forge/rovo-actions.js`: the three Rovo actions.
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
| Rovo | [Rovo Agent](#rovo-agent): three read-only actions over the same engine |
| Innovation | Replaying a draft rule on past requests, undecided instead of guessed, Smallest fix |
| Teamwork Graph bonus | [Teamwork Graph](#teamwork-graph): five queries, "Remove this edge", safety rule |

## Roadmap

- Record the demo video.

## Links

[Live web demo](https://rehearsal-policy.vercel.app) · [Source](https://github.com/mohamedwael201193/rehearsal) · [Contracts](docs/CONTRACTS.md) · [Visual identity](docs/VISUAL-IDENTITY-V2.md)

## License

[MIT License](LICENSE) · Copyright (c) 2026 Mohamed Wael

<p align="center"><sub>Rehearsal · Atlassian Forge for Jira and Confluence · Teamwork Graph · Runs on Atlassian</sub></p>
