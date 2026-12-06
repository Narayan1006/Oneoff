# OneOff — Threat Model

## 1. Threat Matrix

| Asset | Threat | Mitigation | Test That Proves It |
| --- | --- | --- | --- |
| **Private Originals & Source Zips** | Original high-res image or source zip leaked via `/preview`, public list, or path traversal | Separate `privateRoot` and `publicPreviewRoot`, server-generated UUID filenames, `Path.normalize().startsWith(root)` guard; public DTOs omit private paths. | `ComponentUploadAndPreviewIT.adminUploadCreatesUpcomingComponentAndPublicEndpointsServeOnlyMetadataAndWatermarkedPreview` |
| **Owned Source Zips** | IDOR on download (`GET /api/components/{id}/download` by non-owner) | JWT auth + strict `deliveries.owner_id == currentUser.id` check; 403 for non-owners. | `DeliveryControllerIT.nonOwnerDownloadReturns403` |
| **Component Exclusivity** | Double claim of one component under race condition | `users` -> `components` -> `claims` `FOR UPDATE` + DB partial unique index `WHERE state IN ('HELD', 'CONFIRMED')`. | `ClaimConcurrencyIT.hundredDifferentUsersHoldSameComponentAllowsExactlyOne` & `partialUniqueIndexRejectsDirectDuplicateActiveClaim` |
| **Fairness Quota** | Quota bypass via parallel requests on different components | Lock `users` row (`SELECT ... FOR UPDATE`) before active-hold & rolling 7-day checks. | `ClaimConcurrencyIT.oneUserFiveParallelHoldsAllowsExactlyOne` & `rollingQuotaOfThreeEnforcedAcrossWindowAndClockAdvance` |
| **Claim Confirmation** | Network retry causing duplicate confirm or inconsistent state | `Idempotency-Key` stored per `(user_id, endpoint, idem_key)` with `request_hash` under user lock; replay returns cached response + `Idempotent-Replay: true`, mismatch returns 422. | `ClaimConcurrencyIT.parallelConfirmWithSameIdempotencyKeySucceedsOnceAndMismatchReturns422` |
| **Claim IDOR & Lock DoS** | Accessing another user's claim or holding locks indefinitely | Other user's claim returns 404 (hides existence); `SET LOCAL lock_timeout` maps lock/deadlock errors to 503/409. | `ClaimConcurrencyIT.anotherUserCannotConfirmOrCancelClaim` & `mixedStressTestNeverDeadlocksOrLeaks500` |
| **Server Filesystem & Runtime** | Malicious zip (zip slip `../`, backslash, zip bomb, executables, `node_modules`, encrypted/nested zip) | Whitelist `.jsx .js .css .json .md .txt`, reject traversal/absolute/backslash/hidden/`node_modules`, cap compressed/actual-read bytes/entries/ratio, require `.jsx`, never execute. | `ZipValidatorTest` (`rejectsZipSlipAndBackslashesAndAbsolutePaths`, `rejectsDisallowedExtensionsNodeModulesHiddenFilesAndNestedArchives`, `rejectsZipBombByActualReadBytesAndRatio`) |
| **Server Memory (Image)** | Oversized or disguised image (fake `.png`, pixel bomb) causing OOM | Check magic bytes (PNG/JPG only), cap file size, read `ImageReader` dimensions before full decode, re-encode as stripped JPEG. | `ImagePreviewProcessorTest` (`rejectsFakeImageWithPngExtension`, `rejectsOversizedPixelDimensionsBeforeFullDecode`) |
| **AI Prompts & Search** | Prompt injection via component description or user query | Retrieved text marked as untrusted data; system prompt isolates instructions; AI tools call service layer only with capped tool calls. | `AiSafetyIT.maliciousDescriptionCannotEscalateOrLeakPrivateData` |
| **Owned Component Source (AI)** | Cross-user tweak access (`POST /api/components/{id}/tweak`) | Service layer verifies `deliveries.owner_id == currentUser.id` before reading source or generating v+1. | `AiTweakControllerIT.nonOwnerTweakReturns403` |
| **LLM Budget** | AI cost abuse / token exhaustion | Per-user rate limit (429) + daily global/per-user token & cost cap tracked in `ai_usage`. | `AiBudgetServiceTest.blocksRequestsAfterDailyTokenCap` |
| **User Accounts** | Login/register brute force & user enumeration | Rate limiting on `POST /api/auth/login` and `/register` (429 + `Retry-After`), generic login error message, Argon2id hashing (8–128 char cap). | `AuthAndSecurityIT.rateLimitOnLoginAndRegisterReturns429WithRetryAfter` & `loginGenericErrorAndAccessMeAndNoSecretsLogged` |
| **JWT Auth** | JWT misuse (refresh as access, access as refresh, replay/stolen refresh, missing secret) | Explicit `type` claim (`ACCESS` vs `REFRESH`), SHA-256 hashed rotating refresh tokens with reuse revocation, fail-fast startup on weak/missing secrets. | `AuthAndSecurityIT.tokenValidationExpiredTamperedAndTypeChecks` & `refreshRotationReuseDetectionAndLogout` |
| **Delivered Source** | Owner shares or leaks downloaded zip | `LICENSE.txt`, per-file header comments (`license_id`, `owner_id`), SHA-256 hashes, and `downloads` audit log (traceability, not DRM). | `DeliveryServiceTest.injectsLicenseHeadersAndLogsDownloadAudit` |
| **Admin Capabilities** | Admin account takeover / privilege escalation | Registration ignores role field (always `MEMBER`); `ADMIN` seeded via env/config only (fails fast on weak/missing password); `@PreAuthorize("hasRole('ADMIN')")`. | `AuthAndSecurityIT.roleAuthorizationMemberGets403AndAdminGets200` |
| **Drop Fairness / Pre-Drop Access** | Premature claim or rescheduling of `ACQUIRED` component | `Component.effectiveStatus(now)` gates `UPCOMING` vs `AVAILABLE` using UTC `Clock`; `scheduleComponent` rejects past `dropAt` (422) and non-`UPCOMING` components (409); admin schedule endpoints require `ROLE_ADMIN`. | `DropSchedulingIT.lazyEvaluationCountdownFiltersAndSchedulerIdempotency` & `adminScheduleValidationAuthorizationAndAutoAssign` |
| **Secrets & Logs** | Secrets, passwords, or JWTs leaked in application logs | Structured JSON logs with `requestId` MDC; DTO/filter redaction; error handler returns safe messages without stack traces. | `AuthAndSecurityIT.loginGenericErrorAndAccessMeAndNoSecretsLogged` |

---

## 2. What We Do Not Defend Against (Honesty Rule)

OneOff **does not claim to prevent copying**:
1. **Screenshots & Screen Recording**: Any user viewing a public preview in a browser can take a screenshot.
2. **Determined Copying / Re-implementation**: A developer can inspect a preview image and manually rewrite a similar component, or strip `license_id`/`owner_id` header comments from a downloaded zip.
3. **In-Memory Single-Instance Limits**: In v1, the in-memory rate limiter resets on restart and does not share state across multiple backend instances (documented in [README.md](file:///c:/projects/Oneoff/Oneoff/README.md)).
