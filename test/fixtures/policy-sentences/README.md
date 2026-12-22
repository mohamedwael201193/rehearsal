# Real policy sentences

80 sentences quoted from 11 public purchasing policies, each with its source link, split in half by the SHA-256 of the sentence.

- `locked-40.json`: set aside before the sentence reader was written. Not used to build or adjust it.
- `dev-40.json`: used while building.
- `node split.mjs` checks the split.

`locked-40.json` SHA-256: `b272144c4c48eec380f21b096f4258ed7f94c3fd3c884c6f1eee1033eb4ae58a`

Limits of the sample: a person chose where to start and stop in each policy, and one person wrote the expected readings.

## Scoring, fixed before the first run

Each sentence is compared by hand with its expected reading.

- **Correct:** the sentence is read as a rule or a duty; every amount, bound, currency, approver, prohibition and exception in the expected reading is present and right; the main action is structured; anything else the sentence says is shown word for word.
- **Not understood:** the compiler says so and applies nothing. Safe, and counted as a miss.
- **Wrong reading:** the compiler applies something the sentence does not say, or drops a limit, exception, approver or condition without showing it. Any sentence that states no rule but is read as one is also wrong.

Target: at least 80% of the sentences that state a rule are correct, with no wrong reading in all 40.
