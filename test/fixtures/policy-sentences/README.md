# Real policy sentences

80 sentences quoted from 11 public purchasing policies, each with its source link, split in half by the SHA-256 of the sentence.

- `locked-40.json`: set aside before the sentence reader was written. Not used to build or adjust it.
- `dev-40.json`: used while building.
- `node split.mjs` checks the split.

`locked-40.json` SHA-256: `b272144c4c48eec380f21b096f4258ed7f94c3fd3c884c6f1eee1033eb4ae58a`

Limits of the sample: a person chose where to start and stop in each policy, and one person wrote the expected readings.

## Second blind set: rules written before any of its policies was opened

- **Policies:** at least 8, from organisations not used in the 80 sentences above nor while building the reader (listed below).
- **Choosing sentences:** `node select.mjs <policy.txt> <count>`. The script decides, by a fixed word rule and the lowest SHA-256 digests. Only text damaged by PDF extraction (two sentences run together, a heading glued to a sentence, a cut-off end) is passed over, for the next one in digest order.
- **What counts as a spending rule:** a duty, approval, limit, permission or ban on how people buy, pay for or document a purchase. Definitions, descriptions of what an office or a supplier does, and general remarks are not rules.
- **Labels:** written before the run. `quotes` is used for a stated number of quotes or bids, `documentation` for papers and records that must be made or handed in, `prohibited` for bans and "only", `other` for any other duty or permission. An approval names who approves, when the sentence does.
- **Scoring:** the script in `test/policy-sentence-score.mjs` and the definitions below, run once. A sentence kept in its own words counts as correct only when the kind of duty and every amount, number, approver and exception is right. Kept whole without the right kind is a miss. Reading a non-rule as a duty is wrong.

`locked-40-v2.json` SHA-256: `e3b5c792ff23611b9982bc0a59f5d9478da37c7781446024ee9c39702a3847b5`. 40 sentences from 10 organisations; 30 state a rule. Locked before the reader was run on any of them; the reader is the one in commit `1f0d217`.

Policies read while building, and so barred from the second set: Central State University, University of Hartford, Hamilton College, University of Louisville, City of Alcoa, City of American Canyon, City of Traverse City, IFM, St Joseph's (Emmaus), Culture&, Magistrates Association, Washington State School for the Blind, Butte County Office of Education, Hall County Schools, UT Dallas, South West College, Atlantic Technological University, Marino Institute of Education, Cal Poly Pomona Foundation, Happy Valley Family Center, St. Mary's University.

## Third blind set, locked before the reader was run on it

- **Policies:** 44 public purchasing policies from organisations used in neither earlier set. 16 were set aside by the lowest SHA-256 of their address, before any of the 44 was read. The other 28 were used for development.
- **Choosing sentences:** by `select.mjs`, unchanged. The 16 policies take turns until there are 40 sentences. Only text damaged in extraction is passed over; the 7 cases are listed in the file.
- **Labels:** two separate automated passes from [label-guide.md](label-guide.md), which agreed on 75 of 80 candidates, and a third pass for the other 5. No person checked them before the run. The passes saw neither the reader nor its output.
- **Difference from the second set:** `other` is used only when no more specific kind fits, and a bare "$" means US dollars.
- **Two readings are scored**, once each: the app's own reader alone, and the app with the second reading by the language model, along the path the product uses (`test/policy-second-reading.mjs`).

`locked-40-v3.json` SHA-256: `85a845e77c7fe982b55f7f5a2ad66832f96cc6ad34f644c13ecbe2d25422f2d7`. 40 sentences from 16 organisations; 34 state a rule.

## Scoring, fixed before the first run

Each sentence is compared by hand with its expected reading.

- **Correct:** the sentence is read as a rule or a duty; every amount, bound, currency, approver, prohibition and exception in the expected reading is present and right; the main action is structured; anything else the sentence says is shown word for word.
- **Not understood:** the compiler says so and applies nothing. Safe, and counted as a miss.
- **Wrong reading:** the compiler applies something the sentence does not say, or drops a limit, exception, approver or condition without showing it. Any sentence that states no rule but is read as one is also wrong.

Target: at least 80% of the sentences that state a rule are correct, with no wrong reading in all 40.

## Result of the first set

The reader was committed in `ebf4909` before `locked-40.json` was opened, then run once.

| Set | Rules read correctly | Not understood | Wrong readings | Sentences without a rule, left alone |
|---|---:|---:|---:|---:|
| `locked-40.json`, not used while building | **5 of 32 (16%)** | 27 | **0** | 8 of 8 |
| `dev-40.json`, used while building | 30 of 33 (91%) | 3 | 0 | 7 of 7 |

**The 80% target was missed.** The gap between the two sets shows that the reader learned the wording it was built on and does not carry over to other policies. None of the 9 locked sentences that name an amount or an approver was read. What did hold is the safety rule: nothing was misread, and every unread sentence is reported and not applied.

The script first counted 6 correct. The hand check lowered that to 5: only the first part of S054 was read, and the rest was reported as unread. The script now applies the same rule. The reader was not changed between opening the locked set and recording this result. The file has been used for development since, so later counts on it are not blind.

### Every miss in the locked set

| Id | Sentence |
|---|---|
| S002 | While quotations may initially be obtained verbally, emailed, or written copies should be obtained and retained on record with the eventual purchas... |
| S008 | All purchases exceeding the EU Public Procurement Directive Thresholds, currently €215,000 (excluding VAT) for goods and service, shall be advertis... |
| S010 | Approved Suppliers who have an agreement with the College to supply goods and/or services at agreed terms must be used. |
| S011 | The appointment of Approved Suppliers is to be undertaken as a result of competitive process in accordance with the threshold values established in... |
| S013 | In the case of equal quotes (in terms of cost and quality), a local supplier shall be given preference. |
| S020 | Purchase shall be agreed by a meeting of the Trustees or by all-trustees email. |
| S021 | Two quotes in writing shall be sought or the reasons shall be documented. |
| S023 | £0 – £1000 – Supplier can be chosen by a trustee, presented to the board in a short summary for vote. |
| S025 | £10,001+ – Lead trustee needs to receive a minimum of 3 quotes, present the summary to the board for vote. |
| S027 | Once the quote(s) is received from the suppliers, at least three trustees need to review the quotes before being presented to the board. |
| S028 | Good business practice and the responsibility for the expenditure of University funds dictate that the University follows a policy of obtaining com... |
| S038 | ALL orders over $2,500 will be reviewed by the Finance Department and are subject to final approval by the COO & Senior Vice President of Finance. |
| S039 | NOTE: Any request to spend restricted grant funds are reviewed and approved by the Controller or Senior Accountant. |
| S040 | A Cost-Price Analysis Form (.pdf) must be completed and submitted prior to any check request or purchase order being approved. |
| S045 | The Information Security Advisory Committee (ISAC) members serving Departments/Divisions or Elected/Appointed Officials may approve purchases of it... |
| S047 | Certain grant programs may have specific circumstances where the use of gift cards is necessary for optimal service delivery to program recipients. |
| S053 | In cases where vendor terms require execution beyond existing County agreements, review from the County Attorney is mandatory. |
| S054 | The County P-Cards shall not be used for goods and services not directly related to official County business; to avoid compliance with the County’s... |
| S056 | The use of P-Cards for these items should be limited to instances where there is substantial benefit, for example, a purchase within a short period... |
| S058 | The pCard shall be used to charge only official government purchases wherever Mastercard is accepted and in conjunction with current contracts. |
| S060 | Prior to issuing pCards to their employees, departments should ensure that the Merchant Category Codes (MCCs) of those prohibited merchant categori... |
| S064 | Agencies shall use the form SPO-035 to request the use of the pCard for blocked purchases. |
| S066 | They in turn may delegate to a Division Manager an award authority up to $25,000. |
| S067 | However, in the event the City Manager or a Department Head may be absent for a period of time, s/he may temporarily delegate their full award auth... |
| S069 | Purchase orders are required for purchases of $10,000 and above, regardless of whether the transaction is for a single item or multiple items. |
| S073 | Travel reimbursement calculations must involve mileage from the starting address of the employee’s regularly assigned duty station or home, whichev... |
| S078 | Specific dates of lodging must be listed on the reimbursement request, which shall be substantiated by a zero-balance receipt from a commercial lod... |

## Result of the second set

Scored once, on 23 December 2026, by the reader in commit `1f0d217`. Saved in `locked-40-v2-first-run.json`.

| Rules read correctly | Not understood | Wrong readings | Sentences without a rule, left alone |
|---:|---:|---:|---:|
| **19 of 30 (63%)** | 10 | **7** (1 rule, 6 sentences without a rule) | 4 of 10 |

**Both targets, 80% correct and no wrong reading, were missed.** Reading rose from 16% to 63% on unseen policies, and the price was wrong readings, which the first set did not have.

- **One rule was turned around (T026):** "does not exceed $250,000" was read as over $250,000. Negated comparisons were then corrected in general, with their own tests. The set was not scored again.
- **Six sentences that state no spending rule were kept as duties.** They are shown word for word.
- **None of the seven changes an answer.** The reader kept each one as a requirement, and requirements never decide a request.
- **Not all correct readings are equally deep.** Of the 19, 7 name a specific kind of duty (approval, tender, order, papers); 12 are "another duty or permission" with the sentence kept whole.

One person chose the policies, wrote the labels and built the reader, so a reader with other labels may count differently.

| Id | Result | Difference | Sentence |
|---|---|---|---|
| T002 | not understood | left unread | BID CORRECTIONS: After the bid opening, the bidder may not amend, correct, modify, or change in any fashion a bid which would be contradicto |
| T004 | not understood | kept in its own words; the kind of duty was not recognised | DISTRIBUTION: One copy of the purchase order shall be given to the vendor, one to the Finance Department, and one maintained in the departme |
| T008 | wrong | a sentence that states no rule was read as one | Section 5.7 Quantities and Price shall apply to vendor list bid procedures. |
| T010 | not understood | left unread | No staff member, including the Town Manager, will use reserve funds for discretionary expenditures without the express approval of the Selec |
| T011 | not understood | left unread | Competitive bidding may be conducted either by "open" bidding (i.e., the sealed bids are opened in full view of all who may wish to witness  |
| T014 | wrong | a sentence that states no rule was read as one | The Procurement Department may suggest the individual who should be contacted, or it may determine that it is not suitable for demonstration |
| T015 | not understood | kept in its own words; the kind of duty was not recognised | However, even if the requirement for the waiver of advertisement is granted, the Procurer must still competitively procure the goods, equipm |
| T020 | not understood | kept in its own words; the kind of duty was not recognised | If there are limited sources of supply, purchases may be approved without two or more bids, but the department must justify the purchase wit |
| T021 | not understood | kept in its own words; the kind of duty was not recognised | In addition to the information normally required for processing, this requisition must also note the purchase order number issued by Materia |
| T026 | wrong | min is 250000, expected null; max is null, expected 250000 | In order to purchase goods or services from a Supplier that is not a University Preferred Supplier (listed in the University Buying Guide) t |
| T028 | wrong | a sentence that states no rule was read as one | Once a Supplier Gateway account has been approved, the Supplier is responsible for maintaining their account information, as needed. |
| T030 | not understood | left unread | Where a relevant approved supplier list exists, approved suppliers will be used unless written permission is received from the Trust Board o |
| T032 | not understood | left unread | When seeking approval, TCAT will ensure that it has the relevant information about the supplier, including the supplier’s name, address and  |
| T033 | wrong | a sentence that states no rule was read as one | SIPs should include cost estimates, both capital and revenue, associated with the achievement of each objective, including success criteria  |
| T034 | wrong | a sentence that states no rule was read as one | The Trust Board must ensure appropriate action is being taken to maintain financial viability including addressing variances between the bud |
| T035 | not understood | left unread | To avoid any misunderstanding that might arise, all members, the Trust Board, leadership team and staff with significant financial or spendi |
| T036 | wrong | a sentence that states no rule was read as one | The signature sign off on the form details the order in which the list should be signed and approved. |

## Result of the third set

Scored once, on 23 December 2026, by the reader in commit `649f9f0`. Results are in `locked-40-v3-first-run.json`, and the model's answers in `locked-40-v3-proposals.json`.

| Reading | Rules read correctly | Not understood | Wrong readings | Sentences without a rule, left alone |
|---|---:|---:|---:|---:|
| The app's own reader alone | 16 of 34 (47%) | 15 | 6 (3 rules, 3 without a rule) | 3 of 6 |
| **With the second reading** | **30 of 34 (88%)** | 1 | **5** (3 rules, 2 without a rule) | 4 of 6 |

The targets were at least 88% of rules and at most one wrong reading. **The first was met with the second reading; the second was missed.** On the 168 undamaged development sentences the same reader gets 136 of 148 rules (92%) with 6 wrong readings; those were used to adjust it, so they are not a blind result.

"With the second reading" takes the person to accept every proposal that passes the check and to leave out what the model calls a remark. Of the 40 sentences, 38 were sent to the model.

| Id | What went wrong |
|---|---|
| V004 | A council's duty to adopt purchasing policies was kept as a duty; the label calls it general governance |
| V006 | "Above the value of R10 million" was dropped, and the named approver with it. Amounts in currencies the app does not read are now reported; the set was not scored again |
| V008 | Not understood: two allowances in one sentence |
| V021 | "The manual should be consulted" was kept as a duty; the label calls it a pointer to another document |
| V022 | A written notice was kept as a general duty, and "other than" was not shown as an exception |
| V038 | A duty to repeat a tender was read, with one duty too many |

None of these can decide a request: each is kept in its own words, or reported as not understood.

## Result of the fourth set

40 sentences from 26 organisations that appear in no earlier set: 32 state a rule and 8 do not. SHA-256 of `locked-40-v4.json`, committed in `667bef9` before the reader was run on it:

`c791b66725678c1af84de9196e971368eadf6bb128131e7d0e995d7a3a93ccac`

Scored once, on 23 December 2026, by the reader in commit `0d7035f`. Results are in `locked-40-v4-first-run.json`, and the models' answers in `locked-40-v4-answers.json`.

| Reading | Rules read correctly | Not understood | Wrong readings | Sentences without a rule, left alone |
|---|---:|---:|---:|---:|
| The app's own reader alone | 13 of 32 (41%) | 18 | 3 (1 rule, 2 without a rule) | 6 of 8 |
| **With the second reading** | **26 of 32 (81%)** | 4 | **3** (2 rules, 1 without a rule) | 7 of 8 |

The targets were at least 88% of rules and at most one wrong reading. **Both were missed.** Wrong readings went from 5 to 3 and the share of rules read went from 88% to 81%, on different sentences.

What changed since the third set: two models answer apart, a third is asked where they differ (9 of the 40 sentences here), and two readers have to agree. Without agreement the sentence is left to a person. All 40 sentences were asked. In the first attempt one batch of 6 came back without a usable answer; nothing had been scored, and only those 6 were asked again.

**How the expected answers were made.** Two automated passes labelled 78 candidate sentences apart and agreed on 72; a third pass settled the other 6. The label guide is the one used for the earlier sets. No person checked the labels. Five damaged sentences were passed over when the 40 were chosen.

| Id | What went wrong |
|---|---|
| W006 | Left unread |
| W012 | Left unread |
| W018 | A duty to hand in an evaluation report was kept as a duty; the label calls it general governance |
| W019 | Left unread |
| W027 | A daily limit of €125,000 was named in the sentence but not in the reading |
| W035 | Left unread |
| W039 | "No more than £200 a night without a manager's authorisation" was read as up to £200; the approval is needed above it |

None of these can decide a request. Two were then corrected in general: a reading that leaves out an amount, and one that turns "no more than X without approval" around, now go to a person. The set was not scored again. On the 251 development sentences, which were used to adjust the reader and are not a blind result, it reads 196 of 221 rules with 5 wrong readings.
