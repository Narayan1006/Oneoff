# Mutation Sanity Check (`ClaimConcurrencyIT` & `LockOrderVerificationTest`)

Executed on throwaway local branches (`mutation-check` and `mutation-lock-order`, both deleted after verification) against Testcontainers PostgreSQL (`pgvector/pgvector:pg16`) and Mockito `InOrder`.

| Mutation | Expected Failing Test | Actual Failing Test(s) | Outcome |
| --- | --- | --- | --- |
| **(a)** Remove `FOR UPDATE` on component row in `hold` | `ClaimConcurrencyIT.hundredDifferentUsersHoldSameComponentAllowsExactlyOne` | Absorbed by `uq_claims_active_component` (logged `23505` warnings); added `CapturedOutput` assertion so missing `FOR UPDATE` now fails `hundredDifferentUsersHoldSameComponentAllowsExactlyOne` | **Caught** (with `CapturedOutput` check) |
| **(b)** Remove `users` row `FOR UPDATE` lock | `ClaimConcurrencyIT.oneUserFiveParallelHoldsAllowsExactlyOne` | `oneUserFiveParallelHoldsAllowsExactlyOne` (5 vs 1), `rollingQuotaOfThreeEnforcedAcrossWindowAndClockAdvance` (5 vs 1), `parallelConfirmWithSameIdempotencyKeySucceedsOnceAndMismatchReturns422` (`uq_idempotency_user_endpoint_key`) | **Caught (3 tests)** |
| **(c)** Drop partial unique index `uq_claims_active_component` | `ClaimConcurrencyIT.partialUniqueIndexRejectsDirectDuplicateActiveClaim` | `ClaimConcurrencyIT.partialUniqueIndexRejectsDirectDuplicateActiveClaim` | **Caught (1 test)** |
| **(d)** Write `idempotency_keys` without rollback on payment failure | `ClaimConcurrencyIT.failedConfirmRollsBackIdempotencyKeyAndAllowsRetryWithSameKey` | `ClaimConcurrencyIT.failedConfirmRollsBackIdempotencyKeyAndAllowsRetryWithSameKey` (`replayed()` expected `false` but was `true`) | **Caught (1 test)** |
| **(e)** Reverse lock order in `cancel` (`claims -> components -> users`) | `LockOrderVerificationTest.cancelLocksUsersThenComponentsThenClaims` | `LockOrderVerificationTest.cancelLocksUsersThenComponentsThenClaims` (`VerificationInOrderFailure`) | **Caught (1 deterministic test)** |
