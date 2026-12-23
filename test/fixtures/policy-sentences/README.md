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
