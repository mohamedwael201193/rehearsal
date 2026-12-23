<p align="center">
  <a href="https://rehearsal-policy.vercel.app"><img src="assets/rehearsal-banner.svg" alt="Rehearsal: rehearse the rule before you publish it." width="100%"></a>
</p>

**See which past purchase requests a new spending rule would change, before you publish it.** Rehearsal is a Forge app for Jira and Confluence, for finance, procurement and operations leads.

Write the rule in short sentences. The first screen answers three things: what the rule says, how many past requests would get a different answer and for how much money, and which requests it cannot decide and what each one is missing. After you publish, a weekly check lists requests that were decided differently from the rule.

<img src="docs/screenshots/01-first-screen.png" alt="First screen: the draft rule, 21 of 48 past requests would change, $40,621, and three requests that cannot be decided with the missing fact named" width="100%">

<sub>Sample data: 48 invented requests.</sub>

## Try it

- **Install (production, needs a Jira administrator):** [judge installation link](https://developer.atlassian.com/console/install/61cb3d9c-49e4-4072-8f75-c5c442b275e7?signature=AYABeAhdgAMM8h9Ggiulv%2F2851cAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucB2YKVmKwjG%2BFGpQxjcz6mVgAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDAzeP9pzST5r7mm%2FRgIBEIA7l1WgmN%2FoOgtV%2BLOYt7aAVippcrcRPO23rYMQddyI3fOLi%2Fv4dQZAaVi0wSVHiytxOzhfcAUDwUMahXYAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgH1iZg5t7qtk7ILwF3nZCz2AAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMa9RduWvOxY%2BKJEifAgEQgDviaZhYicx2TXfI6%2FY%2FObM9a6QqW4NGK6RzOcU704nXwiIIlWRSwIgcA%2F444iMbDBi4L5%2FXfM3wDfuSbAAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAbZ8zGERrBG8fAELUwd1s0EAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAy0OsxFSI4IL2qEzjUCARCAOwsqHNO81HLAJU9kCCXoTiIWyLj56PybTj5%2FhP9v77nVg2jHtmpAcUsCHDYlCh%2FygKOVUiwdYtMOu4tiAgAAAAAMAAAQAAAAAAAAAAAAAAAAAG%2FtrwL2i4GLl%2BBcxHoQkML%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADIqH%2Bq9uPMqwaqbb7rtHX8pJEu8ygUK16aLdgNZCH1FzYPS3Y7BcUqOa%2FX20qgVMabtw5atf2jZLeD6KUfoPYt6qwI%3D&product=jira&product=confluence)
- **No install:** [web demo](https://rehearsal-policy.vercel.app). It runs the same engine on sample data; it is not connected to Jira.
- **Builds:** production 3.5.0 and development 4.8.0, both from commit `e3a8be0`. The changes on this branch are not deployed yet, so the install link and web demo show the earlier build.
- **Video:** not recorded yet.

## Proof

Each figure has its own data set and its own count. They measure different things and are not combined.

| What was measured | Data | Result | Reproduce |
|---|---|---|---|
| Reading real policy sentences, blind | 40 sentences from 10 public organisations, locked by hash after the reader was frozen, scored once | **19 of 30** rules read (63%; target 80%, missed). **7 wrong readings** (target 0, missed): one limit turned around, since fixed, and 6 sentences without a rule kept as duties. None of them decides a request | `node --test test/policy-sentences-locked-v2.test.mjs` |
| The same, first reader | 40 earlier sentences from 11 organisations | 5 of 32 rules read (16%), 0 wrong | [all results](test/fixtures/policy-sentences/README.md) |
| Replay on real spending records | 581 purchase orders of the District of Columbia. Public records, not a customer | Raising a $10,000 limit to $25,000 changes **54 of 581** answers, **$959,243**; 0 undecided. A separate calculation agrees on 581 of 581 | `npm run replay:public` |
| What team data decides | The same 581 records, publishing agency standing in for team | **0** undecided with the agency known, **79** without it | `npm run replay:public` |
| What Teamwork Graph decides | 48 invented requests, goal-backed draft | Undecided: **2** with the full graph, **6** without teams, **21** without goal links, **23** without both | `npm run proof` (`goalAblation`) |
| Same answer alone or in a batch | 1,000 random batches of 72 generated requests, mocked graph with failed and hidden reads | Every answer equals the single check | `npm test` |
| Automated tests | This repository | **555** tests, including **23,000** generated cases, and **27** verifier checks | `npm test && npm run verify` |

The purchase orders come from the Office of Contracting and Procurement under CC BY 4.0. The what-if limit is ours, not the District's. Source, licence, omissions and file hash: [data/public](data/public/README.md). Sentence sources, scoring rules and every miss: [policy-sentences](test/fixtures/policy-sentences/README.md).

**Seen live in Jira** on 22 December 2026, on an earlier build (development 4.1.0), with 13 demonstration issues: a goal-backed draft changed 7 of 13 answers, $27,350. Undecided requests went from 3 with the full graph to 5 without teams, 8 without goal links and 9 without the graph.

## How it works

1. **Read.** Each sentence becomes a typed rule: scope, amount, condition, approvers. A long policy sentence that states a duty is kept in its own words, with the amount, approver, quotes or papers it names; it is shown for a person to check and decides nothing. Any other sentence that is not fully understood is marked and not applied. Where a supported wording is close, the app offers it, and nothing changes until a person accepts it.
2. **Collect.** Amount, supplier, category and approver come from Jira fields or labelled lines. Where there are none, fixed patterns read the summary, description and comments. Receipts say which: "Jira field" or "extracted from description". Two competing amounts, or an estimate, leave the fact unknown, and "approved by" in the text is never counted as a decision.
3. **Replay.** The rule runs on past requests with ordinary code: no model call, clock or randomness. A missing fact gives **undecided**, with the fact named.
4. **Decide.** A person answers the undecided requests. Publishing is blocked while a sentence is unread or a request is undecided.
5. **Publish.** The rule goes to Confluence with a tamper-evident SHA-256 digest of its inputs. The digest shows that inputs match; it does not show who ran it.
6. **Check weekly.** Requests that drifted from the rule, caps close to their limit, and requests with missing data.

Rules it reads:

- "Requests over $5,000 need VP approval." · "Gift cards are always refused."
- "All procurement requests over $25,000 require Finance Director approval and Legal sign-off within 48 hours."
- "Vendor spend over $25,000 per quarter needs Procurement and VP approval."
- "Requests over $2,000 not linked to a goal need VP approval."

<p align="center"><img src="assets/diagram-architecture.svg" alt="Architecture: Jira, Confluence and Rovo surfaces, the Forge app, Teamwork Graph and the shared engine" width="100%"></p>

## Teamwork Graph

Five queries run as the viewing person, with that person's access.

| Query | Effect |
|---|---|
| `atlassianUserInTeams` | Decides rules that name a team |
| `jiraWorkItemGoals` | Decides rules that need a linked goal |
| `atlassianGoalUpdates` | Decides rules on goal health |
| `atlassianTeamMembers` | Lists team rosters for reference; changes no verdict |
| `atlassianTeamsBySpace` | Shows which teams the announcement would miss; changes no verdict |

A failed, partial or hidden read leaves the request undecided. A completed read that finds no goal counts as "not linked", and the app warns when no request has a visible goal.

## Rovo and MCP

- **Rovo agent**, Rehearsal Policy Advisor, four read-only actions: rehearse a draft, check an issue, measure what the graph decides, list this week's drift. Try: "Rehearse: Requests over $5,000 need VP approval. Everything else goes to Finance."
- **MCP server:** `npm run mcp`, five read-only tools over stdio. Four use supplied or sample requests; `rehearsal_rehearse_live_jira` reads Jira with your own API token.

Both use the engine the app uses, and neither can publish a rule or change an issue.

## Run it

Node 24 or later.

```bash
git clone https://github.com/mohamedwael201193/rehearsal.git && cd rehearsal
npm ci && npm ci --prefix web
npm test && npm run verify
npm run build:web      # web demo
npm run build:forge    # interface for Jira and Confluence
forge deploy -e development
forge install --site <your-site> --product jira
```

`src/engine` rules and replay · `src/forge` Jira, Confluence, Rovo and graph · `mcp` MCP server · `web` interface · `data/public` public records

## Limits

- The four built-in packs hold invented requests. No customer has used Rehearsal yet.
- About a third of the rules in an unseen policy are still not read, and a general remark can be kept as a duty (first row of the proof table). A rule that should decide requests works best as a short sentence like the examples above.
- Reading facts from ticket text is tested on tickets we wrote to be messy, not on a customer's, and has not been seen live.
- Rules are read in English. Other currencies than USD, EUR and GBP stay undecided.
- Event triggers, the weekly digest and the optional approval gate have no signed-in person, so they never read the graph. The gate blocks clear violations only.
- Period totals read up to 300 earlier issues; beyond that a cap stays undecided.
- Not yet seen live: a Rovo chat, a delivered weekly page, a space with linked teams, and a goal-health rule changing an answer. Tests cover them with mocked replies.

The manifest declares no external hosts. Every scope is listed in [manifest.yml](manifest.yml).

[MIT License](LICENSE) · Copyright (c) 2026 Mohamed Wael
