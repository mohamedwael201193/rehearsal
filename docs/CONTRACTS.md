# Rehearsal core contracts

ESM, Node 24, no new dependencies. `src/engine/policy-compiler.js`, `src/engine/replay-engine.js` and `src/data/*` are pure and browser-safe: no Node imports, clock, randomness or network. Invalid input returns diagnostics or throws a `TypeError` with a clear message.

## Verdicts and facts

Verdicts: `AUTO_APPROVED` < `NEEDS_FINANCE` < `NEEDS_VP` < `REFUSED` (severity 0 to 3), plus `UNDECIDED`.

```
Request {
  id, key, summary,
  amount: number|null, currency: 'USD'|string,
  requester: {accountId, displayName}, approver: {accountId, displayName}|null,
  teams: string[]|null,            // null or [] means unknown, never "no team"
  teamProvenance: 'TEAMWORK_GRAPH_LIVE'|'MANUAL_OVERRIDE'|'DEMO_LEDGER'|'UNKNOWN',
  vendorStatus: 'approved'|'new'|'unverified'|null,
  category: 'software'|'hardware'|'travel'|'events'|'contractors'|'gift_cards'|'office'|'training'|null,
  recurring: boolean, emergency: boolean,
  createdAt, decidedAt: ISO string|null, decisionHours: number|null,
  previousOutcome: verdict|null,
  source: 'JIRA_LIVE'|'DEMO_LEDGER'
}
```

Missing facts: `amount`, `currency` (not the rule's), `percent`, `days`, `attendees`, `goal_health`, `team_membership`, `vendor_status`, `category`, `policy_coverage` (no clause applies).

## Compiler: `src/engine/policy-compiler.js`

```
compilePolicy(text, {knownTeams = []} = {}) -> AST {
  version: 1, source, clauses: Clause[], diagnostics: Diagnostic[] }
Clause {
  id: 'c1'.., index, enabled: true,
  kind: 'rule'|'fallback'|'unparsed',
  absolute: boolean,               // REFUSED verdict, or "always" / "never" / "regardless"
  rawText, span: {start, end},
  conditions: {
    amount: {min, max, minInclusive, maxInclusive}|null,   // null bound = open
    teams: string[], vendorStatus: string[], categories: string[],
    recurring: true|null, emergency: true|null },
  exceptions: [{conditions, rawText, span}],
  verdict,
  tokens: [{type: 'amount'|'team'|'vendor'|'category'|'verdict', field?, value, rawText, start, end}]
}
Diagnostic { code, severity: 'error'|'warning'|'info', message, clauseIds, span|null }
```

- `source.slice(start, end) === rawText` for every span, always.
- Codes: `UNPARSED_CLAUSE` (error), `SHADOWED_CLAUSE`, `OVERLAPPING_RANGES` (only when verdicts differ and neither clause wins by priority or specificity), `AMBIGUOUS_WORDING`, `MISSING_FALLBACK`, `INVALID_RANGE` (error). An ambiguous or unparsed sentence is never guessed into a rule.
- `up to`, `at most`, `under or equal` include the bound; `under`, `below`, `over`, `more than` exclude it; `at least`, `or more`, `from` include it; ranges and `between` include both.
- `clausePriority(ast)` returns enabled rule clauses in evaluation order.
- Mutations return a new AST by editing the text at the token span and recompiling, so text and AST cannot disagree: `patchClauseThreshold(ast, clauseId, field, value)`, `patchClauseTeam(ast, clauseId, oldTeam, newTeam)`, `patchClauseVerdict(ast, clauseId, verdict)`. `toggleClause(ast, clauseId, enabled?)` leaves the text alone. Enabled flags survive other patches. `renderPolicyText(ast)` returns the source with disabled clauses removed.
- `createHistory(ast)` -> `{current, push(ast), undo(), redo(), canUndo, canRedo}`.

## Which clause wins

1. Absolute clauses, in text order.
2. Other rules, most specific first (count of constrained dimensions among team, vendor, category, recurring, emergency; amount does not count), then text order.
3. The fallback.

An exception that applies makes its clause not match.

## Missing facts (three-valued)

Each clause is true, false or unknown for a request. Walk the priority order, collecting the verdicts of unknown clauses until the first true clause or the end.
- If all collected verdicts and the true clause agree, the request is decided: the missing fact changes nothing.
- Otherwise `UNDECIDED`, with the facts that caused it. `matchedClauseId` is the first unknown clause.
- Nothing true and nothing unknown: `UNDECIDED` with `policy_coverage`.

## Replay: `src/engine/replay-engine.js`

```
evaluateRequest(ast, request) -> {verdict, matchedClauseId, missingFacts, explanation}
replay({draft: AST, requests, baseline = null, announcementTeam = null}) -> {
  traces: [{requestId, matchedClauseId, previousOutcome, rehearsedOutcome, flipped, flipDirection,
            missingFacts, resolutionProvenance, explanation, amount}],
  clauses: [{clauseId, decided, flipped, flippedAmount, undecided}],
  summary: {total, byOutcome, flipped, flippedAmount, undecided, undecidedAmount,
            byDirection: {TIGHTENED: {count, amount}, ...}},
  teams: [{team, total, flipped, tightenedAmount, loosenedAmount, blockedAmount, undecided}],
  finance: {before, after, undecided, delta, hoursPerReview, estimatedHoursDelta, basis},
  audienceGap }
```

- `baseline` null uses `previousOutcome`; otherwise the baseline AST is evaluated.
- Direction: `UNRESOLVED` if either side is undecided or null (never a flip); `NEWLY_BLOCKED` when it becomes `REFUSED`; `TIGHTENED` / `LOOSENED` by severity; else `UNCHANGED`.
- Money is summed in integer cents.
- A person in several teams counts once, under the team the matched clause used, otherwise the first alphabetically. Unknown teams go in an `Unknown` row, so team totals always equal the summary.
- `hoursPerReview` is the median `decisionHours` of requests Finance or a VP decided. With none, it and the estimate are null. `basis` states the sample size.
- `audienceGap`: `{status: 'NOT_REQUESTED'|'COMPLETE'|'PARTIAL'|'UNKNOWN', announcementTeam, missing: [person], unknown: [person], covered}`. It covers requesters and approvers of flipped requests. People with unknown teams go in `unknown`, never counted as covered; if everyone is unknown the status is `UNKNOWN`. Approver teams come from the optional `peopleTeams: {accountId: string[]|null}` argument, falling back to that person's own requests.

A flip is a change, not an error. No text may call it a mistake.

## Receipt: `src/engine/receipt.js` (no Node imports; hashing is `src/engine/sha256.js`)

`canonicalJson(value)`, `sha256(value)`, `createReceipt({ast, requests, result, timestamp, mode})`, `verifyReceipt(receipt, payload) -> {valid, failures: string[]}`.
Fields: `schema`, `policyDraft`, `astHash`, `datasetHash`, `twgSnapshotHash`, `summaryCounts`, `mode`, `timestamp`, `contentHash` (everything but timestamp and hashes of itself), `receiptHash` (everything but itself). `verifyReceipt` recomputes the replay from the payload. Call it a "Tamper-evident SHA-256 digest". It does not show who made the record, and no text may say it does.

## Data: `src/data/q4-finance-ledger.js`

`Q4_FINANCE_LEDGER` (48 requests), `SAMPLE_POLICIES` ([{id, title, text, announcementTeam}], 3), `LEDGER_LABEL = 'Sample data: 48 invented requests'`. The data is invented and must always be labelled so.

## Forge

Every adapter takes its `@forge/api` dependencies as arguments, so tests need no Forge runtime.
- `createTwgClient({requestTeamworkGraph, kvs, now})` -> `resolveTeams(accountIds, {viewerId, overrides, simulateEmpty})` -> `{byAccount: {id: {teams: string[]|null, provenance, reason}}, status: 'ok'|'partial'|'empty'|'unavailable', errors}`. Reasons: `NO_ROWS`, `QUERY_ERROR`, `TIME_BUDGET`.
- `createJiraAdapter({requestJira})` -> `fetchRequests({jql, maxResults})` -> `{requests, source, label, fetched, skipped, truncated}`. The ledger is used only when a successful search finds no usable purchase requests. A failed search is reported as an error, never replaced with sample data.
- `createConfluenceAdapter({requestConfluence})` -> `getPage(id)`, `publish({...})` -> `{pageId, version, url}`; `renderReceiptStorage(...)` escapes all user text.
- `createStorage({kvs, now})`.
- `createHandlers(deps)` in `src/forge/handlers.js` holds the resolver logic; `src/index.js` only wires it.

Saved rehearsals are private to their author. Receipt history is shared and holds counts, hashes, the page id and the publisher, never request details. Only Jira admins may change a team override, never the admin of a single project; it applies to everyone and every change is logged with who and when. `receiptHash` does not cover owner decisions; `publicationDigest` covers `receiptHash` and `ownerDecisionsHash`.

Every call acts as the signed-in user. Publishing recompiles and replays on the server, never trusting results sent by the browser. It is refused while a clause is unparsed or an undecided request has no owner decision in `undecidedDecisions: {requestId: verdict}`.

## Goal health and new request facts

`atlassianGoalUpdates` fills `goals[].state` before the replay, through `runRehearsal`, publish, the issue check and drift. It needs `read:graph:goal:atlassian` and `read:graph:goal-update:atlassian`. A goal whose update cannot be read, or that lies beyond the lookup limit (40 when a sentence reads health, 12 for display), keeps `state: null`: unknown. Sample goals keep their sample states. Removing goals removes health. The event trigger never queries the graph. The workflow gate reads teams and goals as the person moving the issue.

Jira description lines or same-named custom fields give `percent` (`Discount: 18%`), `days` (`Days: 12`, `Leave days: 3`) and `attendees` (`Attendees: 25`). Conflicting or malformed values are left out. The active rule stores the team names its wording uses, so later checks read the same sentences.

## Rovo agent actions

Agent `rehearsal-policy-agent`; all actions are `GET`, read-only and run as the person asking (`src/forge/rovo-actions.js`). Forge calls `handler(payload, context)`: inputs are in `payload`, the current issue or page in `payload.context`, the account in `context.principal.accountId`.

| Action | Input | Result |
|---|---|---|
| `rehearse-policy-draft` | `{policyText (max 10000), projectKey?, announcementTeam?}` | `{source, note?, requests, outcomes, changed, changedDollarsUSD, changesByDirection, undecided, largestChanges (max 10), notUnderstood, suggestedSmallestFix, announcement?, teamLookup, warnings}` |
| `check-issue-policy` | `{issueKey?}` (else the issue in context) | `{source, published, issueKey, verdict, approver, decidingSentence, missingFacts, goals, requesterTeams}` or a `message` |
| `ablate-teamwork-graph` | `{policyText?}` (else published rule, else sample Goal-backed draft) | `{source, note?, policy, requests, undecided: {fullGraph, withoutTeams, withoutGoals, withoutGoalHealth, withoutGraph}, ...}` |

Every result has `ok`; failures are `{ok: false, error: {code, message}}`. Only a consent request is thrown, so Forge can ask for access. Sample requests are used only when a successful Jira search finds none, and `note` says so. `withoutGoalHealth` is null when the wording does not read health.

## Handlers

Every call returns `{ok: true, data}` or `{ok: false, error: {code, message}}`.

| Handler | Input | `data` |
|---|---|---|
| `getWorkspaceContext` | `{}` | `{accountId, displayName: string\|null, product: 'jira'\|'confluence'\|null, canEditTeams, storageAvailable, samplePolicies: [{id,title,text,announcementTeam}], ledgerLabel, rehearsals: [{title,policyText,by,at}]}` |
| `compilePolicy` | `{text, knownTeams?}` | `{ast}` |
| `runRehearsal` | `{text, mode?: 'jira'\|'ledger', jql?, issueKeys?: string[1..50], announcementTeam?, simulateEmptyGraph?, disabledClauseIds?, knownTeams?, saveAs?}` | Run (below) |
| `listProjects` | `{}` | `{projects: [{key,id,name}]}` (max 50, user can create) |
| `seedSampleJiraRequests` | `{projectKey \| projectId, confirm: true}` | `{status: 'CREATED'\|'PARTIAL'\|'EXISTING', projectKey, keys: string[], jql, message, failed: number, unassigned: string[]}` |
| `saveTeamOverride` | `{accountId, teams: string[] ([] clears)}` | `{override: {accountId,teams,by,at}}` |
| `listSpaces` | `{}` | `{spaces: [{id,key,name}]}` (max 50, visible to user) |
| `publishToConfluence` | runRehearsal input plus `{spaceId \| pageId, parentId?, title?, projectKey?, onlyProject?, undecidedDecisions?, graphAudience?: 'SITE', allowSampleRehearsal?: true}`. `onlyProject` keeps the requests of one project out of those read. Without `projectKey` the gate checks the whole site. `graphAudience: 'SITE'` asks to open the wording to the site in Teamwork Graph; it is done only if the page, its parents and its space were read and are open. A rule rehearsed on invented requests only goes into force only when a Jira admin sends `allowSampleRehearsal: true`, which is logged first | `{page: {pageId,version,url}, receipt, publication: {ownerDecisionsHash,publicationDigest}, ownerDecisions, receiptSaved, activated, notActivated: null\|'NOT_ADMIN'\|'SAMPLE_ONLY', graphAudience: null\|{readers: 'SITE'\|'PUBLISHER', why}, projectKey}` |
| `getReceiptHistory` | `{limit?}` | `{receipts: [{receiptHash,contentHash,timestamp,mode,source,by,pageId,ownerDecisionsHash,publicationDigest,flipped,undecided,ownerDecisions}]}` |

```
Run {
  mode, source: 'JIRA_LIVE'|'DEMO_LEDGER', label, fetched, skipped, truncated,
  requests: Request[],   // requester.displayName, teams, teamProvenance; requesterSource: 'SAMPLE_ASSIGNED' only on sample issues
  traces, summary, audienceGap,          // same objects as in result
  result,                                // full replay result
  teamLookup: 'ok'|'partial'|'empty'|'unavailable'|'not_used',
  graph: {status, errors}, warnings: [{code, message}],
  overrides: [{accountId, by, at}], knownTeams, ast
}
```

Error codes: `BAD_INPUT`, `UNAUTHENTICATED`, `FORBIDDEN`, `CONFIRM_REQUIRED`, `SAMPLE_FAILED`, `PUBLISH_REFUSED`, `JIRA_SEARCH_FAILED`, `CONFLICT`, `CONFLUENCE_FAILED`, `MARKER_CONFLICT`, `STORAGE_UNAVAILABLE`, `TOO_LARGE`, `INTERNAL`.

After seeding, call `runRehearsal` with `issueKeys: data.keys` (no wait for the search index); `data.jql` finds them later.
