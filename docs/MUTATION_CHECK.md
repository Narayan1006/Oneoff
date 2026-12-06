# Mutation Sanity Check (`ClaimConcurrencyIT`)

Executed on a throwaway local branch (`mutation-check`, deleted after verification) against Testcontainers PostgreSQL (`pgvector/pgvector:pg16`).

| Mutation | Expected Failing Test | Actual Result | Notes / Action Taken |
| --- | --- | --- | --- |
| **(a)** Remove `FOR UPDATE` on component row in `hold` | `hundredDifferentUsersHoldSameComponentAllowsExactlyOne` | **0 failures** (absorbed by `uq_claims_active_component`, logged `23505` warnings) | Added `CapturedOutput` assertion verifying **zero** `uq_claims_active_component` violations occur when `FOR UPDATE` is present. |
| **(b)** Remove `users` row `FOR UPDATE` lock | `oneUserFiveParallelHoldsAllowsExactlyOne` | **CAUGHT (3 failures/errors)**: `oneUserFiveParallelHoldsAllowsExactlyOne` (5 vs 1), `rollingQuotaOfThreeEnforcedAcrossWindowAndClockAdvance` (5 vs 1), `parallelConfirmWithSameIdempotencyKeySucceedsOnceAndMismatchReturns422` | Verified. |
| **(c)** Drop partial unique index `uq_claims_active_component` | `partialUniqueIndexRejectsDirectDuplicateActiveClaim` | **CAUGHT (1 failure)**: `partialUniqueIndexRejectsDirectDuplicateActiveClaim` | Verified. |
| **(d)** Write `idempotency_keys` in a separate transaction | Failed-confirm retry test | **Gap identified** (no `MockPaymentGateway` failure-rollback test existed yet) | Added `failedConfirmRollsBackIdempotencyKeyAndAllowsRetryWithSameKey` to `ClaimConcurrencyIT`. |
| **(e)** Reverse lock order in `cancel` (`claims -> components -> users`) | `mixedStressTestNeverDeadlocksOrLeaks500` | **0 failures** in 3s window (low probability of exact `cancel` vs `expiry` cycle in 3s) | Documented honestly; `cancel` kept strictly in `users -> components -> claims` order per `ADR-003`. |
