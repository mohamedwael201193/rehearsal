# How to label a policy sentence

Input: a list of { id, org, sentence }. Output: the same ids with { "id", "damaged", "expected" }.

`damaged`: true ONLY when text extraction broke the sentence: two sentences run together, a heading or page header glued to it, a cut-off start or end, table cells mixed in, words broken by OCR. Otherwise false. Label damaged ones too.

`expected`: null when the sentence states no spending rule. Otherwise:
{"scope": short text or null, "amount": null or {"min","minInclusive","max","maxInclusive","currency","per"}, "actions":[{"type","who","count"}], "alternatives": null, "exceptions": text or null, "deadline": text or null, "otherConditions": text or null}

## Is it a rule?
A spending rule is a duty, approval, limit, permission or ban on how people buy, pay for, or document a purchase, expense, card or supplier contract. This includes duties on staff who run the process (tenders must be opened by two officers; the buyer must keep records).
NOT rules (expected null): definitions; descriptions of what an office, system or supplier does or usually does; statements of purpose or principle with no concrete duty ("the policy aims to..."); how something is evaluated or calculated; what may happen as a consequence (discipline); pointers to other documents; general remarks; duties that have nothing to do with purchasing, spending or paying (general governance, job descriptions).

## amount
Only a money limit that says which purchases the rule covers. "over $5,000" = min 5000 minInclusive false; "up to / not exceeding / does not exceed $5,000" = max 5000 maxInclusive true; "less than" = maxInclusive false; "$5,000 or more", "at least" = min inclusive. A missing side is null with inclusive false. currency is a three letter code taken from the sentence itself: a bare "$" is USD, whatever the country of the organisation. `per`: null, or "person", "month", "year" when the limit is per that. If a sentence has two or more separate limits, use the first and say so in otherConditions with the words "SEVERAL AMOUNTS".

## actions (one or more)
- approval: someone with authority must approve, authorise or sign off, before or for it. A person signing their own form, claim or a delivery note is documentation, not approval. `who` = the approver as written, without "the" (null when none is named). Several approvers: one action each.
- quotes: a number of quotes/bids/estimates to get. `count` = the number or null.
- competitive_bid: a tender, bidding, RFP or competitive process is required.
- purchase_order: a purchase order or requisition is required.
- contract: a written or signed contract is required.
- documentation: papers, forms, claims, invoices or records that must be made, kept, attached, filled in or handed in (receipts, reports, justification in writing). Sending a form for approval is documentation and an approval.
- prohibited: a ban, or an "only" limit on what is allowed. `who` null.
- other: any other duty or permission (may use, must follow the policy, must declare, payment within 30 days, waivers such as "no quotes are needed"). Use it only when none of the kinds above fits: never list `other` beside a more specific kind.
Use the most specific type for each thing the sentence demands. Do not add an action the sentence only mentions in passing. "No X without approval by Y" is an approval by Y, not a ban. A permission to approve ("the Director may approve up to $5,000") is an approval by that person.

## exceptions
The words of a part that opens with unless, except, excluding, other than, apart from or save for, else null. "If", "subject to" and "where possible" are not exceptions.

Label only what the sentence itself says. Do not guess from context.
