# V3 strategy: owner decisions D1–D11 (pending)

Copied from the V3 integration plan (project file `plans/Opurnota-V3-integration-plan.md`, section 7) so they have a path in this repository. All are pending until the owner answers.

| # | Question | Recommendation |
|---|---|---|
| D1 | Approved rewards go into the listener's live wallet (new function, `bonus` type) or a separate payout? | Live wallet after admin batch approval. Needs a separate OK because it writes to the live wallet. |
| D2 | Guest picks a category: offer only to listeners of that category (dispatch change), or everyone with the topic shown? | Everyone + topic tag first; Phase 2 after data. |
| D3 | How does "Break" stop live dispatch without changing live functions? | Break = app stops presence ping (listener goes offline under live rules) + shows Break. |
| D4 | Different rate per category? | No, same live rate. |
| D5 | Which "direct service expenses" in the profit formula, and how many days of referred-guest usage count? | Admin-set per-minute expense (Agora + gateway), 30-day window. |
| D6 | Reward ৳10–30: fixed per task or admin picks within range? | Admin sets a fixed amount per task. |
| D7 | Does a listener earn a reward for sessions with a guest they referred? | No (collusion risk). |
| D8 | Keep both achievement "performance bonus" and live monthly bonus? | Live bonus unchanged; levels give badge + task access only. |
| D9 | Put Terms/Privacy/Refund on the live web before lawyer review? | No, after review. |
| D10 | When do existing users see the consent screen? | One week after W3 deploy, announced on the notice board. |
| D11 | Who gets referral cash rewards? | KYC-verified listeners only. |
