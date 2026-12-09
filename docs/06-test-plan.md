# OneOff — Test Plan & Traceability Matrix

## 1. Test Environments
- **Unit (`*Test.java`)**: JUnit 5 + Mockito; fast, no DB. Runs in Maven `test` phase.
- **Integration (`*IT.java`)**: JUnit 5 + Spring Boot Test + **Testcontainers (`pgvector/pgvector:pg16`)** + mock `ChatModel`/`EmbeddingModel`. Runs in Maven `verify` phase (Docker / GitHub Actions CI).
- **Frontend (`*.test.tsx`)**: Vitest + React Testing Library. Runs in CI via Docker/Node.
- **Load (`k6/*.js`)**: k6 against Docker Compose stack (M6).

---

## 2. Requirements Traceability Matrix

| Req ID | Test Type | Test Name | Where It Runs |
| --- | --- | --- | --- |
| **FR-1** | Integration | `AuthAndSecurityIT.registerIgnoresRoleAndHandlesDuplicateEmailSafely` | Testcontainers / CI |
| **FR-2** | Integration | `AuthAndSecurityIT.loginGenericErrorAndAccessMeAndNoSecretsLogged` | Testcontainers / CI |
| **FR-3** | Integration & E2E | `AuthAndSecurityIT.tokenValidationExpiredTamperedAndTypeChecks`, `refreshRotationReuseDetectionCsrfAndLogout`, `e2e/web-hold-flow.mjs` (reload persistence + logout) | Testcontainers / Playwright / CI |
| **FR-4** | Integration | `AuthAndSecurityIT.roleAuthorizationMemberGets403AndAdminGets200` | Testcontainers / CI |
| **FR-5** | Integration | `ComponentUploadAndPreviewIT.adminUploadCreatesUpcomingComponentAndPublicEndpointsServeOnlyMetadataAndWatermarkedPreview` | Testcontainers / CI |
| **FR-6** | Unit | `ZipValidatorTest` (zip slip, zip bomb, disallowed ext, hidden/`node_modules`, too many entries, missing `.jsx`) | JUnit 5 / CI |
| **FR-7** | Unit | `ZipValidatorTest` & `ComponentService` (stream-only inspection, zero `ProcessBuilder`/execution) | JUnit 5 / CI |
| **FR-8** | Unit | `ImagePreviewProcessorTest` (`rejectsFakeImageWithPngExtension`, `rejectsOversizedPixelDimensionsBeforeFullDecode`) | JUnit 5 / CI |
| **FR-9** | Unit / Integration | `ImagePreviewProcessorTest.resizesToMax800DiffersFromOriginalAndBurnsWatermarkPixels`, `ImagePreviewProcessorTest.twoPassWatermarkMeetsMinimumContrastOnLightDarkMidGreyAndSaturatedBackgrounds` (`>= 1.50:1` across white, `#FFFDF6`, mid-grey, black, cobalt) & `ComponentUploadAndPreviewIT` | JUnit 5 + Testcontainers |
| **FR-10** | *(Retired — GIF out of scope for v1)* | N/A | N/A |
| **FR-11** | Integration | `DropSchedulingIT` (lazy evaluation, idempotent bulk flip, leaves `ACQUIRED`/`AVAILABLE` untouched, deterministic section ordering & pagination stability across `AVAILABLE`/`UPCOMING`/`ACQUIRED`, and `drop_at` promotion to top of `Live now`) | Testcontainers / CI |
| **FR-12** | Integration | `DropSchedulingIT.lazyEvaluationCountdownFiltersAndSchedulerIdempotency` (fixed `Clock` at `dropAt` without job) | Testcontainers / CI |
| **FR-13** | Integration | `DropSchedulingIT.adminScheduleValidationAuthorizationAndAutoAssign` (2/day at 20:00 IST auto-assign; demo seed in M11) | Testcontainers / CI |
| **FR-14** | Integration | `ClaimConcurrencyIT.holdUpcomingAndAcquiredRejected` & `expiryLazyAndScheduledJobAreIdempotent` | Testcontainers / CI |
| **FR-15** | Integration | `ClaimConcurrencyIT.rollingQuotaOfThreeEnforcedAcrossWindowAndClockAdvance` & `parallelConfirmWithSameIdempotencyKeySucceedsOnceAndMismatchReturns422` | Testcontainers / CI |
| **FR-16** | Integration | `ClaimConcurrencyIT.invalidTransitionMatrix` & `anotherUserCannotConfirmOrCancelClaim` | Testcontainers / CI |
| **FR-17** | Integration | `ClaimConcurrencyIT.expiryLazyAndScheduledJobAreIdempotent` | Testcontainers / CI |
| **FR-18** | Integration | `ClaimConcurrencyIT.invalidTransitionMatrix` & `holdUpcomingAndAcquiredRejected` | Testcontainers / CI |
| **FR-19** | Integration | `ClaimConcurrencyIT.oneUserFiveParallelHoldsAllowsExactlyOne` & `rollingQuotaOfThreeEnforcedAcrossWindowAndClockAdvance` | Testcontainers / CI |
| **FR-20** | Integration | `ClaimConcurrencyIT.parallelConfirmWithSameIdempotencyKeySucceedsOnceAndMismatchReturns422` | Testcontainers / CI |
| **FR-21** | Integration | `ClaimConcurrencyIT.responsesNeverExposeOtherUsersEmailsIdsOrClaims` | Testcontainers / CI |
| **FR-22** | Integration | `DeliveryAndAuditIT.ownerDownloadsValidZipWithHeadersNoJsonStampedUseClientPreservedLicenseAddedAndSha256Stored`, `nonOwnerMemberGets404`, `nonOwnerAdminGets404`, `heldOnlyUserGets404`, `anonymousGets401`, `twoParallelFirstDownloadsProduceOneDeliveryAndIdenticalBytes`, `tenParallelFirstDownloadsProduceOneDeliveryAndIdenticalBytes`, `downloadRateLimitReturns429WithRetryAfter` | Testcontainers / CI |
| **FR-23** | Integration | `DeliveryAndAuditIT.downloadCreatesAuditRowWithUserIdDeliveryIdVersionIpAndTruncatedUserAgent`, `hostileTitleSanitizedInContentDisposition`, `responsesNeverLeakPrivatePaths`, `largeNearCapZipStreamsWithMatchingContentLength`, `nonUtf8EntryIsSkippedWithWarningAndPreservedUntouched`, `adminDeliveryLookupByLicenseIdAndSha256WorksForAdminAnd403ForMember`, `orphanDeliveryFilesOlderThanGracePeriodAreCleanedUpWhileReferencedAndFreshFilesAreKept` | Testcontainers / CI |
| **FR-24** | Integration | `AiSearchIT.semanticSearchEmbedsMetadataOnlyAndRanksResults` | Testcontainers (Mock EmbeddingModel) |
| **FR-25** | Integration | `AiTweakControllerIT.ownerTweakCreatesVersionedZipAndNonOwnerReturns403` | Testcontainers (Mock ChatModel) |
| **FR-26** | Integration | `AiUploadHelperIT.adminGetsMetadataSuggestionsAndMemberGets403` | Testcontainers (Mock ChatModel) |
| **FR-27** | Unit / Integration | `AiBudgetServiceTest.blocksRequestsAfterDailyTokenCap` | JUnit 5 + Testcontainers |
| **FR-28** | Frontend | `App.test.tsx` (7), `PublicPages.test.tsx` (7), `ClaimFlows.test.tsx` (8) + Playwright `e2e/smoke.mjs` (axe a11y + 2-user hold contention) | Vitest + RTL / Playwright Docker / CI |
| **FR-29** | Integration | `ErrorFormatIT.allErrorStatusesReturnStandardJsonWithRequestId` | Testcontainers / CI |
| **NFR-1** | Integration | `ClaimConcurrencyIT.hundredDifferentUsersHoldSameComponentAllowsExactlyOne` | Testcontainers / CI |
| **NFR-2** | Integration | `ClaimConcurrencyIT.oneUserFiveParallelHoldsAllowsExactlyOne` & `rollingQuotaOfThreeEnforcedAcrossWindowAndClockAdvance` | Testcontainers / CI |
| **NFR-3** | Integration | `ClaimConcurrencyIT.mixedStressTestNeverDeadlocksOrLeaks500` | Testcontainers / CI |
| **NFR-4** | Unit / Boot | `StartupConfigTest.failsWithoutJwtSecret` | Spring Boot Test / CI |
| **NFR-5** | Integration | `AuthAndSecurityIT.rateLimitOnLoginAndRegisterReturns429WithRetryAfter` | Testcontainers / CI |
| **NFR-6** | Integration | `AuthAndSecurityIT.loginGenericErrorAndAccessMeAndNoSecretsLogged` | Testcontainers / CI |
| **NFR-7** | Load | `perf/scenario1-burst.js`, `perf/scenario2-read.js`, `perf/scenario3-mixed.js` (`docs/perf/REPORT.md`) | Docker Compose `perf` profile |
| **NFR-8** | CI Pipeline | `.github/workflows/ci.yml` runs full suite with no external API keys | GitHub Actions |

---

## 3. Additional Required Security Tests
- `AiSafetyIT.maliciousDescriptionCannotEscalateOrLeakPrivateData` — feeds prompt-injection text inside a component description into mock `ChatModel` and verifies no private data or invalid files are returned/written.
- `AiTweakControllerIT.nonOwnerTweakReturns403` — verifies cross-user tweak returns 403.

---

## 4. k6 Load Test Plan (`perf/*.js`)
- **Scenario 1 (`perf/scenario1-burst.js`)**: `100` virtual users simultaneously `POST /api/components/{id}/holds` on 1 `AVAILABLE` component -> assert **exactly 1** `201` and 99 `409`/`503`.
- **Scenario 2 (`perf/scenario2-read.js`)**: `50` virtual users for `2 minutes` on `GET /api/components` and `GET /api/components/{id}/preview`.
- **Scenario 3 (`perf/scenario3-mixed.js`)**: `50` virtual users for `2 minutes` across 20 components (`hold`, `confirm`, `cancel`) followed by `perf/check-invariants.sql`.
- **Measured Results**: Recorded in [docs/perf/REPORT.md](file:///c:/projects/Oneoff/Oneoff/docs/perf/REPORT.md) (`docs/perf/raw/*.json`).
- **UPCOMING Preview Redaction (`ADR-018`)**: Verified in `DropSchedulingIT.upcomingPreviewAndMetadataAreRedactedForNonAdminsUntilExactDropAt` (anonymous & member 404 1ns before `dropAt`, `200` at `dropAt` without scheduler, admin access via `/api/admin/components/{id}/preview` with `Cache-Control: no-store`), `Round2Fidelity.test.tsx`, and `e2e/audit.mjs`.
- **Admin Lifecycle, Concurrency & Reconciliation (`ADR-016`)**: Verified in `AdminLifecycleIT` (`patchReplaceDeleteRequireAdminRole`, `editReplaceFilesAndDeleteUpcomingWithAuditAndNoOrphans`, `acquiredAndClaimedComponentsRejectEditReplaceAndDeleteWith409`, `heldAndClaimedHistoryComponentsRejectEditReplaceAndDeleteWith409`, `parallelEditVsHoldProducesCleanOutcomeWithoutDeadlock`, `parallelDeleteVsHoldProducesCleanOutcomeWithoutDeadlock`, `failedReplaceKeepsOldFilesAndLeavesNoOrphans`) and `StorageReconciliationServiceTest`.
- **IST Drops-Per-Day Auto-Assign**: Verified in `DropSchedulingIT.autoAssignWithOneDropPerDayRespectsIstDayBoundary` (`DROPS_PER_DAY=1`, `20:00` `Asia/Kolkata`).
