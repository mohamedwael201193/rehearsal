<p align="center">
  <a href="https://rehearsal-policy.vercel.app"><img src="assets/rehearsal-banner.svg" alt="Rehearsal: rehearse the rule before you publish it." width="100%"></a>
</p>

**See which past purchase requests a new spending rule would change, before you publish it.** Rehearsal is a Forge app for Jira and Confluence, for finance, procurement and operations leads. It is eligible for **Runs on Atlassian** and declares no external hosts.

Write the rule in short sentences. The **Rehearse** view answers three things: what the rule says, how many past requests would get a different answer and for how much money, and which requests it cannot decide and what each one is missing. After you publish, an approval gate on the Jira workflow holds requests to the rule, and a weekly check lists those decided differently.

<img src="docs/screenshots/web-rehearse.png" alt="Rehearse: the draft rule with an amount slider beside the result, 21 of 48 past requests would change, $40,621, and the list of changed requests" width="100%">

<sub>Sample data: 48 invented requests.</sub>

## Try it

- **Install (production, needs a site administrator):** [judge installation link](https://developer.atlassian.com/console/install/61cb3d9c-49e4-4072-8f75-c5c442b275e7?signature=AYABeAhdgAMM8h9Ggiulv%2F2851cAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucB2YKVmKwjG%2BFGpQxjcz6mVgAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDAzeP9pzST5r7mm%2FRgIBEIA7l1WgmN%2FoOgtV%2BLOYt7aAVippcrcRPO23rYMQddyI3fOLi%2Fv4dQZAaVi0wSVHiytxOzhfcAUDwUMahXYAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgH1iZg5t7qtk7ILwF3nZCz2AAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMa9RduWvOxY%2BKJEifAgEQgDviaZhYicx2TXfI6%2FY%2FObM9a6QqW4NGK6RzOcU704nXwiIIlWRSwIgcA%2F444iMbDBi4L5%2FXfM3wDfuSbAAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAbZ8zGERrBG8fAELUwd1s0EAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAy0OsxFSI4IL2qEzjUCARCAOwsqHNO81HLAJU9kCCXoTiIWyLj56PybTj5%2FhP9v77nVg2jHtmpAcUsCHDYlCh%2FygKOVUiwdYtMOu4tiAgAAAAAMAAAQAAAAAAAAAAAAAAAAAG%2FtrwL2i4GLl%2BBcxHoQkML%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADIqH%2Bq9uPMqwaqbb7rtHX8pJEu8ygUK16aLdgNZCH1FzYPS3Y7BcUqOa%2FX20qgVMabtw5atf2jZLeD6KUfoPYt6qwI%3D&product=jira&product=confluence)
- **No install:** [web page](https://rehearsal-policy.vercel.app), and the [app itself on sample data](https://rehearsal-policy.vercel.app/app). It is the same app and the same engine as in Jira, but not connected to Jira.
- **Builds:** production 4.5.0 and development 6.7.0, both from commit `4e50ea4`, as is the web page.
- **Video:** not recorded yet.

### Seven steps, about six minutes

The times are a plan, not a measurement. The first three need no install.

| | Where | Do this | You should see |
|---|---|---|---|
| 0:00 | [Web app](https://rehearsal-policy.vercel.app/app) → **Rehearse** | Drag an amount in the rule | The number of changed requests, the dollar total and the list move with it |
| 1:00 | Same view | Press a changed request | A panel with the sentence that decided it, who signs, and the facts on the request |
| 1:30 | **Teamwork Graph** | Press **Team membership** on the map | The link breaks, undecided goes from 3 to 16, and the 13 requests that lost their answer are listed |
| 2:00 | Jira → Apps → Rehearsal | **Jira & Setup** → **Requests**: create the sample issues in a test project, then open **Rehearse** | The same view on live Jira issues |
| 3:00 | **Rehearse** → the blue button | Answer what is undecided, press **Publish with proof**, choose a space and the project the gate checks. With sample issues only, tick the box that puts the rule in force anyway. Publish | A Confluence page with the rule and its receipt |
| 4:00 | **Teamwork Graph** → **Sent to Atlassian** | Press **Read again** | With the connector on: accepted, waiting and set-aside counts, and the object read back from the graph. Otherwise the object waits, and the card says where to turn the connector on |
| 5:00 | A Jira issue in that project | In **Jira & Setup** → **Gate**, choose a team under **Who approves**, then add the gate to a transition as shown there. Try to move a request that needs approval | Jira blocks it and gives the reason. To see it allowed, a member of that team who did not create the request signs in **Rule check**. This needs a second person: nobody can approve their own request |

## The app

Six views in a sidebar, the same on the web page and inside Jira. All pictures in this section show the web page with sample data, 48 invented requests.

| View | What it does |
|---|---|
| **Home** | A five-step tour and four figures: decided requests, answers that would change, undecided without the graph, attacks blocked |
| **Rehearse** | Sliders and switches on each sentence; the result, a map of all requests and the changed requests recount as you drag. Also: write your own rule, the smallest fix, the weekly guard, publish |
| **Teamwork Graph** | A map of the four links a rule can rest on: team membership, goal links, goal health, space audience. Break one and see which answers are lost. Also: who the announcement would miss, and what was sent to Atlassian |
| **Rule Check** | One request, sentence by sentence, with the approvers. Change a fact and the answer moves |
| **Receipts & Proof** | Print the receipt, change a figure and see the check fail, replay the 581 public records in the browser, the blind test, the attacks |
| **Jira & Setup** | Where requests come from, the approval gate, the weekly digest, teams and access, connection health |

**Teamwork Graph, with team membership broken.** Undecided goes from 3 to 16.

<img src="docs/screenshots/web-teamwork-graph.png" alt="Teamwork Graph map with the team membership link broken: 16 of 48 requests undecided, and the requests that lost their answer" width="100%">

**The receipt.** The digest covers the draft, the requests, their teams and the counts.

<img src="docs/screenshots/web-receipt.png" alt="A thermal printer with a printed receipt: 21 of 48 answers changed, $40,621 affected, and the SHA-256 digest beside it" width="100%">

**Why an answer changed.** The sentence that decided it, and the facts behind it.

<p align="center"><img src="docs/screenshots/web-explain.png" alt="Explanation of request FIN-101: Finance before, approved with this draft, the sentence that decided it and the facts on the request" width="560"></p>

**Rule Check.** One request, sentence by sentence.

<img src="docs/screenshots/web-rule-check.png" alt="Rule Check: one request, approved, with every sentence marked matches or does not match" width="100%">

<table><tr>
<td width="50%"><img src="docs/screenshots/web-landing.png" alt="The web page: Rehearse the spending rule before anyone lives with it"></td>
<td width="50%"><img src="docs/screenshots/web-home.png" alt="Home: the five-step tour and four figures"></td>
</tr></table>

## Proof

Each figure has its own data set and its own count. They measure different things and are not combined.

| What was measured | Data | Result | Reproduce |
|---|---|---|---|
| Reading real policy sentences, blind, with the second reading | 40 sentences from 26 public organisations, locked by hash before the reader was run on them, scored once | **26 of 32** rules read (81%; target 88%, missed). **3 wrong readings** (target at most 1, missed). None of them decides a request | `node --test test/policy-sentences-locked-v4.test.mjs` |
| The same sentences, the app's own reader alone | As above | 13 of 32 rules read (41%), 3 wrong | As above |
| Three earlier blind sets, each on its own reader version | 120 sentences | With an earlier second reading 30 of 34 rules, 5 wrong. Own reader alone: 16 of 34, 6 wrong; 19 of 30, 7 wrong; 5 of 32, 0 wrong | [all results](test/fixtures/policy-sentences/README.md) |
| Getting past the approval gate | 60 scripted attacks: false labels, amounts, descriptions and comments changed after approval, missing facts, forged and copied receipts, the wrong approver, a withdrawal undone by a signature at the same moment, settings changed without the right to, a restricted rule read by the whole site. Jira, storage and the graph are stand-ins | **60 of 60** blocked, and 10 of 10 honest requests pass. Every attack has a removal test: with its check taken out, it gets through, 60 of 60 | `npm run attacks` |
| Replay on real spending records | 581 purchase orders of the District of Columbia. Public records, not a customer | Raising a $10,000 limit to $25,000 changes **54 of 581** answers, **$959,243**; 0 undecided. A separate calculation agrees on 581 of 581 | `npm run replay:public` |
| What team data decides | The same 581 records, publishing agency standing in for team | **0** undecided with the agency known, **79** without it | `npm run replay:public` |
| What Teamwork Graph decides | 48 invented requests, goal-backed draft | Undecided: **2** with the full graph, **6** without teams, **21** without goal links, **23** without both | `npm run proof` (`goalAblation`; rewrites `web/src/proof.json`) |
| Same answer alone or in a batch | 1,000 random batches of 72 generated requests, mocked graph with failed and hidden reads | Every answer equals the single check | `npm test` |
| Automated tests | This repository | **622** tests, including **23,000** generated cases, and **27** verifier checks | `npm test && npm run verify` |

The purchase orders come from the Office of Contracting and Procurement under CC BY 4.0. The what-if limit is ours, not the District's. Source, licence, omissions and file hash: [data/public](data/public/README.md). Sentence sources, scoring rules and every miss: [policy-sentences](test/fixtures/policy-sentences/README.md).

### Seen live

On our own test site, 24 December 2026, with the development build and the current interface. Each picture is cut from a recording of that run, except the picture of Jira's message, which is from 23 December. What has not been seen live is listed under [Limits](#limits).

**A goal's health changes the answers.** The draft says: "Purchases up to $1,000 linked to an on-track goal are auto-approved. Everything else goes to Finance." It was rehearsed on 25 Jira issues and not published. Between the two runs only the status of one goal in Atlassian changed.

| Status of the goal | Would change | Approved | Finance | Undecided |
|---|---|---:|---:|---:|
| On track | 5 of 25, $12,500 | 3 | 21 | 1 |
| Off track | 2 of 25, $10,790 | 0 | 25 | 0 |

The one undecided request has no amount. With the goal off track, the first sentence cannot apply to it, so the amount no longer matters. The draft names no team, so team membership decides nothing.

**On track**

<p align="center"><img src="docs/screenshots/live-goal-on-track.png" alt="Live Jira, goal on track: 5 of 25 past requests would change, $12,500; 3 approved, 21 to Finance, 1 undecided" width="646"></p>

**Off track**

<p align="center"><img src="docs/screenshots/live-goal-off-track.png" alt="Live Jira, goal off track: 2 of 25 past requests would change, $10,790; none approved, 25 to Finance, none undecided" width="646"></p>

**Published rules and approvals reach Teamwork Graph.** The graph has accepted four objects, three rules and one approval, with none waiting or set aside. All four read back the same as sent. Search had not indexed them: all four still said **Not yet**. The approval was signed earlier through the test hook described below.

<p align="center"><img src="docs/screenshots/live-twg-accepted.png" alt="Sent to Atlassian: connected, 4 accepted, 0 waiting, 0 set aside, four objects read back the same as sent and not yet in search" width="640"></p>

**The gate blocks, and nobody approves their own request.** A $900 request could not be moved to Done without a Finance signature.

<p align="center"><img src="docs/screenshots/live-gate-blocked.png" alt="Jira message: Transition failed. Blocked by Rehearsal. Needs Finance approval: Purchases over $500 need Finance approval." width="640"></p>

<p align="center"><sub>23 December. Two parts of one screenshot: the request and Jira's message.</sub></p>

The **Rule Check** view says the same: a requester cannot sign. Here that request is tried against another draft, and the person who asked is chosen as the signer. Nothing is saved in this view.

<p align="center"><img src="docs/screenshots/live-self-approval-refused.png" alt="Rule Check on RGT-10, $900, with its requester chosen as signer: Blocked, people cannot sign their own request. Checked when someone signs in Jira." width="640"></p>

**The weekly digest arrives in Confluence.** This page was written on 23 December.

<p align="center"><img src="docs/screenshots/live-digest-confluence.png" alt="Confluence page Rehearsal weekly spending digest: 11 requests, 1 waiting for data, RGT-1 missing its amount" width="640"></p>

The installation link opens Atlassian's page for the app. It was opened, not used to install.

**On 23 December**, on earlier development builds, in a company-managed project with the gate on its Done transition:

- Blocked: no amount on the request; $7,500 carrying the labels `rehearsal-approved` and `finance-approved`; gift cards, which the rule refuses; $900 without a signature.
- Allowed: $90, which the rule approves by itself, and a request signed by a member of the Finance team.
- Blocked after a signature: the amount raised, the receipt copied to another request, the receipt edited, and a forged signature.

Those approvals were signed through a temporary test hook that called the app's own signing code. A person has not yet pressed Sign in Jira: the test site has one member, who made the requests.

On 22 December, on an earlier build with 13 demonstration issues, a goal-backed draft changed 7 of 13 answers, $27,350. Undecided requests went from 3 with the full graph to 5 without teams, 8 without goal links and 9 without the graph.

## How it works

1. **Read.** Each sentence becomes a typed rule: scope, amount, condition, approvers. A long policy sentence that states a duty is kept in its own words, with the amount, approver, quotes or papers it names; it is shown for a person to check and decides nothing. Any other sentence that is not fully understood is marked and not applied. For those sentences you can ask for a second reading. Two of Forge's language models answer apart, and a third where they differ. Code checks that every part they name is in the sentence and that no amount was left out or turned around. Two readers have to agree; otherwise the sentence stays unread and goes to a person. A person also accepts or refuses each reading. An accepted reading is also only a duty that decides nothing.
2. **Collect.** Amount, supplier, category and approver come from Jira fields or labelled lines. Where there are none, fixed patterns read the summary, description and comments. Receipts say which: "Jira field" or "extracted from description". Two competing amounts, or an estimate, leave the fact unknown, and "approved by" in the text is never counted as a decision.
3. **Replay.** The rule runs on past requests with ordinary code: no model call, clock or randomness. A missing fact gives **undecided**, with the fact named.
4. **Decide.** A person answers the undecided requests. Publishing is blocked while a sentence is unread or a request is undecided.
5. **Publish.** The rule goes to Confluence with a tamper-evident SHA-256 digest of its inputs. The digest shows that inputs match; it does not show who ran it.
6. **Hold the line.** The workflow gate described below.
7. **Check weekly.** Requests that drifted from the rule, caps close to their limit, and requests with missing data.

Rules it reads:

- "Requests over $5,000 need VP approval." · "Gift cards are always refused."
- "All procurement requests over $25,000 require Finance Director approval and Legal sign-off within 48 hours."
- "Vendor spend over $25,000 per quarter needs Procurement and VP approval."
- "Requests over $2,000 not linked to a goal need VP approval."

<p align="center"><img src="assets/diagram-architecture.svg" alt="Architecture: Jira, Confluence and Rovo surfaces, the Forge app, Teamwork Graph and the shared engine" width="100%"></p>

## The approval gate

A Jira administrator adds **Rehearsal spending policy gate** as a validator on a workflow transition in a company-managed project. A request then moves only if the published rule approves it by itself, or everyone the rule names has signed.

- **It fails closed.** No published rule, a missing fact, an unread sentence or a check that could not finish all block, and the message names the reason.
- **Labels and comments prove nothing.** An approver signs in **Rule check** on the issue. The receipt is signed with HMAC-SHA256, with a key kept in Forge's secret storage. It covers the issue, rule, amount, currency, other request facts, the whole description, every comment open to all, where their links point, approver, team and expiry (30 days). If any of them changes, the receipt stops counting. A new comment counts as a change too, so the approver signs again.
- **Roles come from Atlassian teams.** An administrator picks the team that approves for each role in the rule. The approver's membership is read from Teamwork Graph when they sign and again at the gate. Someone who has left the team no longer counts. If the graph cannot be read at the gate, a signature counts only for its first day. Requesters cannot approve their own requests.
- **Team and goal facts are read at the gate** as the person moving the issue. If that read fails, facts signed within the last day by someone's Rule check are used. If there are none, the transition is blocked.
- **A withdrawal stays withdrawn.** Approvals are stored as numbered revisions that are each written once, so a signature given at the same moment cannot bring a withdrawn one back.
- **Limiting words count wherever they stand.** When the rule names something the app cannot check as a field, such as weapons, the gate looks for it in the title, description, details and comments.

The app can show the requests of one project, and the receipt then covers only those. When you publish, you choose whether the gate checks every project or one; the project you were looking at is suggested. One rule is in force at a time, and other projects are not checked.

### Who can change what

| Action | Who | What to know |
|---|---|---|
| Set a person's team by hand | Jira administrators | It counts in every project and replaces what Teamwork Graph says, so it can decide whether a request needs approval at all. Each change is logged with who and when; the log has no screen yet |
| Put a rule in force | Jira administrators, or a project's administrator for that project when no other rule is in force | Others can publish the page, and the gate does not change |
| Put a rule in force that was rehearsed on invented requests only | Jira administrators, after ticking a box for it | Logged before the rule takes effect, and shown beside the rule in Jira & Setup |
| Choose the team that approves for a role | Jira administrators, or the administrator of the project the rule covers | Signatures given for the earlier team stop counting. The choice stays when a rule for the whole site follows, so check it then |
| Sign | Current members of that team, never the requester or creator | |
| Remove the gate | Anyone who can edit the workflow | The app cannot prevent this |

A signature proves what this app recorded, not a legal signature. It does not cover attachments, Jira fields the app does not read, comments limited to a role or group, or a comment typed on the transition screen itself.

## Teamwork Graph

**Read.** Five queries run with the access of the person viewing, signing or moving the issue.

| Query | Effect |
|---|---|
| `atlassianUserInTeams` | Decides rules that name a team, and who may sign an approval |
| `jiraWorkItemGoals` | Decides rules that need a linked goal |
| `atlassianGoalUpdates` | Decides rules on goal health |
| `atlassianTeamMembers` | Lists team rosters for reference; changes no verdict |
| `atlassianTeamsBySpace` | Shows which teams the announcement would miss; changes no verdict |

A failed, partial or hidden read leaves the request undecided. A completed read that finds no goal counts as "not linked", and the app warns when no request has a visible goal.

**Write.** The `graph:connector` module writes two kinds of `atlassian:document`:

| Object | Linked to | Who can read it |
|---|---|---|
| Published rule | The Jira issues approved under it; its address is the Confluence page | Its publisher. Everyone on the site only if the publisher ticks that, and the page, the pages above it and its space were read and none is restricted |
| Signed approval | Its Jira issue, and the rule it was signed under | The approver, the requester and the publisher |

An object counts as written only when the graph lists it as accepted. Refused or failed objects are tried 5 times over about 15 hours, then set aside with the reason until an administrator sends them again. **Teamwork Graph** → **Sent to Atlassian** shows accepted, waiting and set-aside objects, reads the newest back, says whether search has indexed them, and lets an administrator write waiting objects at once. If restrictions cannot be read, the wording stays with the publisher. This is checked at every write, so a restriction added later takes effect at the next approval or publication, not at once. The app sees that a space is open to a group, not who is in the group. Rules that earlier versions opened to the whole site are written again for the publisher only.

The gate also reads a receipt's copy: one that differs or was withdrawn does not count, and neither does one the graph took but cannot show now. A receipt the graph never took is judged without a copy. The graph has no association from a document to a Confluence page, so that link is the object's address.

An organisation administrator has to connect it once, in Atlassian Administration → Apps → your site → Connected apps → Rehearsal → Connections. Until then objects wait, and the gate works without them.

## Rovo and MCP

- **Rovo agent**, Rehearsal Policy Advisor, four read-only actions: rehearse a draft, check an issue and its approvals, measure what the graph decides, list this week's drift. Try: "Rehearse: Requests over $5,000 need VP approval. Everything else goes to Finance."
- **MCP server:** `npm run mcp`, five read-only tools over stdio. Four use supplied or sample requests; `rehearsal_rehearse_live_jira` reads Jira with your own API token.
- **Remote MCP:** the manifest also offers the agent's four actions as tools through Atlassian's MCP server (`rovo:mcp`).

All three use the engine the app uses, and none can publish a rule or change an issue.

## Run it

Node 24 or later.

```bash
git clone https://github.com/mohamedwael201193/rehearsal.git && cd rehearsal
npm ci && npm ci --prefix web
npm test && npm run verify && npm run attacks
npm run build:web      # web demo
npm run build:forge    # interface for Jira and Confluence
forge register         # your own app ID
forge deploy -e development
forge install -e development --site <your-site> --product jira
forge install -e development --site <your-site> --product confluence
```

`src/engine` rules and replay · `src/forge` Jira, Confluence, Rovo and graph · `mcp` MCP server · `web` interface · `data/public` public records

## Limits

- The four built-in packs hold 192 invented requests. No customer has used Rehearsal yet.
- Even with the second reading, about one sentence in six of an unseen policy was misread or left unread (7 of 40, first row of the proof table), and the expected answers were labelled by automated passes, not checked by a person. That is why a reading has to be accepted, and why a long sentence never decides a request. A rule that should decide requests works best as a short sentence like the examples above.
- The second reading uses Forge LLM. Forge gives an app without a paid listing $1.00 of use per hour, shared by every site that installed it, and each sentence is sent to at least two models. After that the button says to try later; nothing else depends on it.
- Reading facts from ticket text is tested on tickets we wrote to be messy, not on a customer's.
- Rules are read in English. Other currencies than USD, EUR and GBP stay undecided.
- Event triggers and the weekly digest have no signed-in person, so they never read the graph. The weekly Confluence page leaves out issues with a Jira security level and totals that include one, and says so.
- Period totals read up to 300 earlier issues; beyond that a cap stays undecided.
- Not yet seen live:
  - **A person pressing Sign in Jira.** It needs a second Finance member on the test site.
  - **Our objects in Rovo Search.** The graph accepted them, but on 24 December 2026 it still reported all four as not indexed, including the three it had accepted by 23 December.
  - **The Rovo agent in chat.** Rovo chat is not available on the test site. Tests cover the agent's actions with mocked replies.
  - **A space with linked teams.**
  - **This build's newest changes:** approvals that cover the description and comments, numbered approval revisions, the check of page restrictions, the confirmation for invented requests, and rule pages without marker lines. They are tested against stand-ins, and the pictures above do not show them.
- Our test site runs the development build. Production comes from the same commit but is not installed there.
- One new test issue could not be linked to a goal, because Atlassian Home for Jira Cloud is turned off on the test site. The goal test used issues that were already linked.

The manifest declares no external hosts, and the language model runs on Atlassian's platform. Every scope is listed in [manifest.yml](manifest.yml).

[MIT License](LICENSE) · Copyright (c) 2026 Mohamed Wael
