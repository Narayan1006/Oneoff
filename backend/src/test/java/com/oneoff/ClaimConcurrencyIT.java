package com.oneoff;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.oneoff.domain.ClaimState;
import com.oneoff.domain.Component;
import com.oneoff.domain.ComponentCategory;
import com.oneoff.domain.ComponentStatus;
import com.oneoff.domain.Role;
import com.oneoff.domain.User;
import com.oneoff.repository.ClaimRepository;
import com.oneoff.repository.ComponentRepository;
import com.oneoff.repository.IdempotencyKeyRepository;
import com.oneoff.repository.UserRepository;
import com.oneoff.security.JwtService;
import com.oneoff.service.ClaimExpiryScheduler;
import com.oneoff.service.ClaimService;
import com.oneoff.service.ClaimService.ClaimConflictException;
import com.oneoff.service.ClaimService.ClaimResponse;
import com.oneoff.service.ClaimService.ConfirmResult;
import com.oneoff.service.ClaimService.QuotaExceededException;
import com.oneoff.service.ComponentService.ResourceNotFoundException;
import com.oneoff.service.MockPaymentGateway;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.stream.Stream;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

@SpringBootTest
@AutoConfigureMockMvc
@ExtendWith(OutputCaptureExtension.class)
class ClaimConcurrencyIT extends AbstractIntegrationTest {

    static class MutableClock extends Clock {
        private Instant current = Instant.parse("2026-12-06T10:00:00Z");
        @Override public ZoneId getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(ZoneId zone) { return this; }
        @Override public Instant instant() { return current; }
        void setInstant(Instant instant) { this.current = instant; }
        void advanceSeconds(long seconds) { this.current = this.current.plusSeconds(seconds); }
    }

    @TestConfiguration
    static class FixedClockConfig {
        @Bean
        @Primary
        Clock claimTestClock() {
            return new MutableClock();
        }
    }

    @Autowired private MockMvc mockMvc;
    @Autowired private ClaimService claimService;
    @Autowired private ClaimExpiryScheduler expiryScheduler;
    @Autowired private ComponentRepository componentRepository;
    @Autowired private ClaimRepository claimRepository;
    @Autowired private IdempotencyKeyRepository idempotencyKeyRepository;
    @Autowired private UserRepository userRepository;
    @Autowired private JwtService jwtService;
    @Autowired private JdbcTemplate jdbcTemplate;
    @Autowired private MutableClock clock;
    @Autowired private MockPaymentGateway mockPaymentGateway;

    @Value("${oneoff.admin.seed.email}")
    private String adminEmail;

    @BeforeEach
    void resetState() {
        clock.setInstant(Instant.parse("2026-12-06T10:00:00Z"));
        idempotencyKeyRepository.deleteAll();
        claimRepository.deleteAll();
        componentRepository.deleteAll();
    }

    /**
     * 100 different users attempt to hold the same AVAILABLE component simultaneously.
     * Note: the test Hikari pool is capped at 40 connections, so at most 40 DB transactions
     * are active at once while 100 threads contend. Asserts exactly 1 HELD, business rejections
     * (COMPONENT_UNAVAILABLE), and <= 5 lock-contention (503) rejections.
     */
    @Test
    void hundredDifferentUsersHoldSameComponentAllowsExactlyOne(CapturedOutput output) throws Exception {
        Component comp = createComponent("Hot Drop", ComponentStatus.AVAILABLE, Instant.parse("2026-12-06T09:00:00Z"));
        List<User> users = new ArrayList<>();
        for (int i = 0; i < 100; i++) {
            users.add(createMember("h100_" + i));
        }

        CountDownLatch ready = new CountDownLatch(100);
        CountDownLatch start = new CountDownLatch(1);
        AtomicInteger successes = new AtomicInteger(0);
        AtomicInteger businessRejections = new AtomicInteger(0);
        AtomicInteger lockContentions = new AtomicInteger(0);

        try (ExecutorService pool = Executors.newFixedThreadPool(100)) {
            List<Future<?>> futures = new ArrayList<>();
            for (User u : users) {
                futures.add(pool.submit(() -> {
                    try {
                        ready.countDown();
                        start.await();
                        claimService.hold(u.getId(), comp.getId());
                        successes.incrementAndGet();
                    } catch (ClaimConflictException ex) {
                        assertThat(ex.getCode()).isEqualTo("COMPONENT_UNAVAILABLE");
                        businessRejections.incrementAndGet();
                    } catch (org.springframework.dao.PessimisticLockingFailureException
                             | jakarta.persistence.LockTimeoutException
                             | jakarta.persistence.PessimisticLockException ex) {
                        lockContentions.incrementAndGet();
                    } catch (Exception e) {
                        throw new RuntimeException(e);
                    }
                }));
            }
            ready.await();
            start.countDown();
            for (Future<?> f : futures) {
                f.get();
            }
        }

        assertThat(successes.get()).isEqualTo(1);
        assertThat(lockContentions.get()).isLessThanOrEqualTo(5);
        assertThat(businessRejections.get() + lockContentions.get()).isEqualTo(99);
        assertThat(output.getAll()).doesNotContain("uq_claims_active_component");

        Integer activeCount = jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM claims WHERE component_id = ? AND state IN ('HELD', 'CONFIRMED')",
            Integer.class, comp.getId()
        );
        assertThat(activeCount).isEqualTo(1);
        assertThat(componentRepository.findById(comp.getId()).orElseThrow().getStatus()).isEqualTo(ComponentStatus.HELD);
    }

    @Test
    void oneUserFiveParallelHoldsAllowsExactlyOne() throws Exception {
        User user = createMember("u5p");
        List<Component> comps = new ArrayList<>();
        for (int i = 0; i < 5; i++) {
            comps.add(createComponent("Comp " + i, ComponentStatus.AVAILABLE, Instant.parse("2026-12-06T09:00:00Z")));
        }

        CountDownLatch ready = new CountDownLatch(5);
        CountDownLatch start = new CountDownLatch(1);
        AtomicInteger successes = new AtomicInteger(0);
        AtomicInteger rejections = new AtomicInteger(0);

        try (ExecutorService pool = Executors.newFixedThreadPool(5)) {
            List<Future<?>> futures = new ArrayList<>();
            for (Component c : comps) {
                futures.add(pool.submit(() -> {
                    try {
                        ready.countDown();
                        start.await();
                        claimService.hold(user.getId(), c.getId());
                        successes.incrementAndGet();
                    } catch (ClaimConflictException ex) {
                        rejections.incrementAndGet();
                    } catch (Exception e) {
                        throw new RuntimeException(e);
                    }
                }));
            }
            ready.await();
            start.countDown();
            for (Future<?> f : futures) {
                f.get();
            }
        }

        assertThat(successes.get()).isEqualTo(1);
        assertThat(rejections.get()).isEqualTo(4);
    }

    @Test
    void rollingQuotaOfThreeEnforcedAcrossWindowAndClockAdvance() throws Exception {
        User user = createMember("quota_u");
        Component c1 = createComponent("Q1", ComponentStatus.AVAILABLE, Instant.parse("2026-12-06T09:00:00Z"));
        Component c2 = createComponent("Q2", ComponentStatus.AVAILABLE, Instant.parse("2026-12-06T09:00:00Z"));
        Component c3 = createComponent("Q3", ComponentStatus.AVAILABLE, Instant.parse("2026-12-06T09:00:00Z"));
        Component c4 = createComponent("Q4", ComponentStatus.AVAILABLE, Instant.parse("2026-12-06T09:00:00Z"));
        Component cCancel = createComponent("QC", ComponentStatus.AVAILABLE, Instant.parse("2026-12-06T09:00:00Z"));

        // Cancelled and Expired claims must NOT count toward quota
        ClaimResponse cancelled = claimService.hold(user.getId(), cCancel.getId());
        claimService.cancel(user.getId(), cancelled.id());

        ClaimResponse h1 = claimService.hold(user.getId(), c1.getId());
        claimService.confirm(user.getId(), h1.id(), "idem-q1-0001");
        ClaimResponse h2 = claimService.hold(user.getId(), c2.getId());
        claimService.confirm(user.getId(), h2.id(), "idem-q2-0002");

        // With 2 confirmed in window, 5 parallel holds -> exactly 1 succeeds (3rd slot)
        List<Component> fiveMore = new ArrayList<>();
        fiveMore.add(c3);
        for (int i = 0; i < 4; i++) {
            fiveMore.add(createComponent("QExtra" + i, ComponentStatus.AVAILABLE, Instant.parse("2026-12-06T09:00:00Z")));
        }
        CountDownLatch ready = new CountDownLatch(5);
        CountDownLatch start = new CountDownLatch(1);
        AtomicInteger wins = new AtomicInteger(0);
        List<ClaimResponse> won = java.util.Collections.synchronizedList(new ArrayList<>());

        try (ExecutorService pool = Executors.newFixedThreadPool(5)) {
            List<Future<?>> fs = new ArrayList<>();
            for (Component c : fiveMore) {
                fs.add(pool.submit(() -> {
                    try {
                        ready.countDown();
                        start.await();
                        won.add(claimService.hold(user.getId(), c.getId()));
                        wins.incrementAndGet();
                    } catch (ClaimConflictException ignored) {
                    } catch (Exception e) {
                        throw new RuntimeException(e);
                    }
                }));
            }
            ready.await();
            start.countDown();
            for (Future<?> f : fs) {
                f.get();
            }
        }
        assertThat(wins.get()).isEqualTo(1);
        claimService.confirm(user.getId(), won.get(0).id(), "idem-q3-0003");

        // 4th hold is rejected with QUOTA_EXCEEDED and nextSlotOpensAt
        assertThatThrownBy(() -> claimService.hold(user.getId(), c4.getId()))
            .isInstanceOf(QuotaExceededException.class)
            .satisfies(ex -> assertThat(((QuotaExceededException) ex).getNextSlotOpensAt())
                .isEqualTo(h1.createdAt().plus(7, ChronoUnit.DAYS)));

        // Advance clock past 7 days -> slot opens and 4th hold succeeds
        clock.setInstant(h1.createdAt().plus(7, ChronoUnit.DAYS).plusSeconds(1));
        ClaimResponse h4 = claimService.hold(user.getId(), c4.getId());
        assertThat(h4.state()).isEqualTo("HELD");
    }

    @Test
    void parallelConfirmWithSameIdempotencyKeySucceedsOnceAndMismatchReturns422() throws Exception {
        User user = createMember("idem_u");
        Component c1 = createComponent("Idem1", ComponentStatus.AVAILABLE, Instant.parse("2026-12-06T09:00:00Z"));
        Component c2 = createComponent("Idem2", ComponentStatus.AVAILABLE, Instant.parse("2026-12-06T09:00:00Z"));
        ClaimResponse h1 = claimService.hold(user.getId(), c1.getId());
        String key = "confirm-key-12345";

        CountDownLatch ready = new CountDownLatch(10);
        CountDownLatch start = new CountDownLatch(1);
        List<ConfirmResult> results = java.util.Collections.synchronizedList(new ArrayList<>());

        try (ExecutorService pool = Executors.newFixedThreadPool(10)) {
            List<Future<?>> fs = new ArrayList<>();
            for (int i = 0; i < 10; i++) {
                fs.add(pool.submit(() -> {
                    try {
                        ready.countDown();
                        start.await();
                        results.add(claimService.confirm(user.getId(), h1.id(), key));
                    } catch (Exception e) {
                        throw new RuntimeException(e);
                    }
                }));
            }
            ready.await();
            start.countDown();
            for (Future<?> f : fs) {
                f.get();
            }
        }

        assertThat(results).hasSize(10);
        assertThat(results.stream().filter(r -> !r.replayed()).count()).isEqualTo(1);
        assertThat(results.stream().filter(ConfirmResult::replayed).count()).isEqualTo(9);
        assertThat(results.stream().map(r -> r.response().id()).distinct().count()).isEqualTo(1);

        // Reuse same Idempotency-Key with a different claim -> 422 IDEMPOTENCY_KEY_REUSE
        ClaimResponse h2 = claimService.hold(user.getId(), c2.getId());
        String token = jwtService.generateAccessToken(user);
        mockMvc.perform(post("/api/claims/" + h2.id() + "/confirm")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                .header("Idempotency-Key", key))
            .andExpect(status().isUnprocessableContent())
            .andExpect(jsonPath("$.code").value("IDEMPOTENCY_KEY_REUSE"));

        // Replaying with the original claim via HTTP returns 200 + Idempotent-Replay: true
        mockMvc.perform(post("/api/claims/" + h1.id() + "/confirm")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                .header("Idempotency-Key", key))
            .andExpect(status().isOk())
            .andExpect(header().string("Idempotent-Replay", "true"));
    }

    @Test
    void failedConfirmRollsBackIdempotencyKeyAndAllowsRetryWithSameKey() {
        User user = createMember("fail_idem");
        Component comp = createComponent("FailIdem", ComponentStatus.AVAILABLE, Instant.parse("2026-12-06T09:00:00Z"));
        ClaimResponse hold = claimService.hold(user.getId(), comp.getId());
        String key = "retry-after-fail-1";

        mockPaymentGateway.setFailNext(true);
        assertThatThrownBy(() -> claimService.confirm(user.getId(), hold.id(), key))
            .isInstanceOf(IllegalStateException.class);

        // Because the failed confirm rolled back, retrying with the SAME key must succeed (not replay an error)
        ConfirmResult retried = claimService.confirm(user.getId(), hold.id(), key);
        assertThat(retried.replayed()).isFalse();
        assertThat(retried.response().state()).isEqualTo("CONFIRMED");
    }

    @Test
    void expiryLazyAndScheduledJobAreIdempotent() {
        User u1 = createMember("exp_u1");
        User u2 = createMember("exp_u2");
        Component c1 = createComponent("Exp1", ComponentStatus.AVAILABLE, Instant.parse("2026-12-06T09:00:00Z"));
        Component c2 = createComponent("Exp2", ComponentStatus.AVAILABLE, Instant.parse("2026-12-06T09:00:00Z"));
        Component cConfirmed = createComponent("Conf1", ComponentStatus.AVAILABLE, Instant.parse("2026-12-06T09:00:00Z"));

        ClaimResponse confHold = claimService.hold(u1.getId(), cConfirmed.getId());
        claimService.confirm(u1.getId(), confHold.id(), "idem-conf-0001");

        ClaimResponse h1 = claimService.hold(u1.getId(), c1.getId());
        ClaimResponse h2 = claimService.hold(u2.getId(), c2.getId());

        // Advance past 10m TTL -> u2 can lazily hold c1 BEFORE expiry job runs
        clock.advanceSeconds(601);
        ClaimResponse u2HoldOnC1 = claimService.hold(u2.getId(), c1.getId());
        assertThat(u2HoldOnC1.state()).isEqualTo("HELD");
        assertThat(claimRepository.findById(h1.id()).orElseThrow().getState()).isEqualTo(ClaimState.EXPIRED);

        // Expiry job releases overdue h2, is idempotent on 2nd run, and never touches CONFIRMED
        int firstRun = expiryScheduler.expireOverdueHolds();
        int secondRun = expiryScheduler.expireOverdueHolds();
        assertThat(firstRun).isEqualTo(1);
        assertThat(secondRun).isEqualTo(0);
        assertThat(claimRepository.findById(h2.id()).orElseThrow().getState()).isEqualTo(ClaimState.EXPIRED);
        assertThat(claimRepository.findById(confHold.id()).orElseThrow().getState()).isEqualTo(ClaimState.CONFIRMED);
    }

    static Stream<Arguments> invalidTransitions() {
        return Stream.of(
            Arguments.of(ClaimState.CONFIRMED, "confirm"),
            Arguments.of(ClaimState.CONFIRMED, "cancel"),
            Arguments.of(ClaimState.EXPIRED, "confirm"),
            Arguments.of(ClaimState.EXPIRED, "cancel"),
            Arguments.of(ClaimState.CANCELLED, "confirm"),
            Arguments.of(ClaimState.CANCELLED, "cancel")
        );
    }

    @ParameterizedTest
    @MethodSource("invalidTransitions")
    void invalidTransitionMatrix(ClaimState initialState, String action) {
        User user = createMember("tr_" + UUID.randomUUID().toString().substring(0, 8));
        Component comp = createComponent("TrComp", ComponentStatus.AVAILABLE, Instant.parse("2026-12-06T09:00:00Z"));
        ClaimResponse hold = claimService.hold(user.getId(), comp.getId());

        switch (initialState) {
            case CONFIRMED -> claimService.confirm(user.getId(), hold.id(), "idem-tr-" + hold.id());
            case CANCELLED -> claimService.cancel(user.getId(), hold.id());
            case EXPIRED -> {
                clock.advanceSeconds(601);
                expiryScheduler.expireOverdueHolds();
            }
            default -> {}
        }

        if ("confirm".equals(action)) {
            assertThatThrownBy(() -> claimService.confirm(user.getId(), hold.id(), "idem-invalid-" + hold.id()))
                .isInstanceOf(ClaimConflictException.class)
                .satisfies(ex -> assertThat(((ClaimConflictException) ex).getCode()).isEqualTo("INVALID_TRANSITION"));
        } else {
            assertThatThrownBy(() -> claimService.cancel(user.getId(), hold.id()))
                .isInstanceOf(ClaimConflictException.class)
                .satisfies(ex -> assertThat(((ClaimConflictException) ex).getCode()).isEqualTo("INVALID_TRANSITION"));
        }
    }

    @Test
    void anotherUserCannotConfirmOrCancelClaim() throws Exception {
        User owner = createMember("own_u");
        User attacker = createMember("att_u");
        Component comp = createComponent("OwnComp", ComponentStatus.AVAILABLE, Instant.parse("2026-12-06T09:00:00Z"));
        ClaimResponse hold = claimService.hold(owner.getId(), comp.getId());
        String attackerToken = jwtService.generateAccessToken(attacker);

        mockMvc.perform(post("/api/claims/" + hold.id() + "/confirm")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + attackerToken)
                .header("Idempotency-Key", "attacker-key-1234"))
            .andExpect(status().isNotFound());

        mockMvc.perform(delete("/api/claims/" + hold.id())
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + attackerToken))
            .andExpect(status().isNotFound());
    }

    @Test
    void holdUpcomingAndAcquiredRejected() throws Exception {
        User user = createMember("ua_u");
        Component upcoming = createComponent("UpComp", ComponentStatus.UPCOMING, Instant.parse("2026-12-06T12:00:00Z"));
        Component acquired = createComponent("AcqComp", ComponentStatus.ACQUIRED, Instant.parse("2026-12-06T08:00:00Z"));

        assertThatThrownBy(() -> claimService.hold(user.getId(), upcoming.getId()))
            .isInstanceOf(ClaimConflictException.class)
            .satisfies(ex -> assertThat(((ClaimConflictException) ex).getCode()).isEqualTo("NOT_DROPPED_YET"));

        assertThatThrownBy(() -> claimService.hold(user.getId(), acquired.getId()))
            .isInstanceOf(ClaimConflictException.class)
            .satisfies(ex -> assertThat(((ClaimConflictException) ex).getCode()).isEqualTo("COMPONENT_UNAVAILABLE"));

        User admin = userRepository.findByEmailIgnoreCase(adminEmail).orElseThrow();
        String adminToken = jwtService.generateAccessToken(admin);
        mockMvc.perform(put("/api/admin/components/" + acquired.getId() + "/schedule")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"dropAt\":\"2026-12-07T14:30:00Z\"}"))
            .andExpect(status().isConflict());
    }

    @Test
    void partialUniqueIndexRejectsDirectDuplicateActiveClaim() {
        User u1 = createMember("idx_u1");
        User u2 = createMember("idx_u2");
        Component comp = createComponent("IdxComp", ComponentStatus.AVAILABLE, Instant.parse("2026-12-06T09:00:00Z"));
        claimService.hold(u1.getId(), comp.getId());

        assertThatThrownBy(() -> jdbcTemplate.update(
            "INSERT INTO claims (id, component_id, user_id, state, expires_at, created_at, updated_at) VALUES (?, ?, ?, 'HELD', NOW(), NOW(), NOW())",
            UUID.randomUUID(), comp.getId(), u2.getId()
        )).isInstanceOf(DataIntegrityViolationException.class);
    }

    @Test
    void mixedStressTestNeverDeadlocksOrLeaks500() throws Exception {
        List<Component> comps = List.of(
            createComponent("S1", ComponentStatus.AVAILABLE, Instant.parse("2026-12-06T09:00:00Z")),
            createComponent("S2", ComponentStatus.AVAILABLE, Instant.parse("2026-12-06T09:00:00Z")),
            createComponent("S3", ComponentStatus.AVAILABLE, Instant.parse("2026-12-06T09:00:00Z"))
        );
        List<User> users = List.of(
            createMember("st1"), createMember("st2"), createMember("st3"), createMember("st4")
        );

        AtomicInteger unexpectedErrors = new AtomicInteger(0);
        Instant stopAt = Instant.now().plusSeconds(3);
        try (ExecutorService pool = Executors.newFixedThreadPool(8)) {
            List<Future<?>> fs = new ArrayList<>();
            for (int t = 0; t < 6; t++) {
                final int worker = t;
                fs.add(pool.submit(() -> {
                    int step = 0;
                    while (Instant.now().isBefore(stopAt)) {
                        User u = users.get((worker + step) % users.size());
                        Component c = comps.get((worker + step) % comps.size());
                        step++;
                        try {
                            ClaimResponse h = claimService.hold(u.getId(), c.getId());
                            if (step % 2 == 0) {
                                claimService.cancel(u.getId(), h.id());
                            } else {
                                claimService.confirm(u.getId(), h.id(), "stress-" + worker + "-" + step);
                            }
                        } catch (ClaimConflictException | ResourceNotFoundException ignored) {
                        } catch (Exception ex) {
                            unexpectedErrors.incrementAndGet();
                        }
                    }
                }));
            }
            for (int e = 0; e < 2; e++) {
                fs.add(pool.submit(() -> {
                    while (Instant.now().isBefore(stopAt)) {
                        try {
                            expiryScheduler.expireOverdueHolds();
                        } catch (Exception ex) {
                            unexpectedErrors.incrementAndGet();
                        }
                    }
                }));
            }
            for (Future<?> f : fs) {
                f.get();
            }
        }

        assertThat(unexpectedErrors.get()).isEqualTo(0);
        for (Component c : comps) {
            Integer active = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM claims WHERE component_id = ? AND state IN ('HELD', 'CONFIRMED')",
                Integer.class, c.getId()
            );
            assertThat(active).isLessThanOrEqualTo(1);
        }
    }

    @Test
    void responsesNeverExposeOtherUsersEmailsIdsOrClaims() throws Exception {
        User owner = createMember("pub_owner");
        User other = createMember("pub_other");
        Component comp = createComponent("PubComp", ComponentStatus.AVAILABLE, Instant.parse("2026-12-06T09:00:00Z"));
        ClaimResponse hold = claimService.hold(owner.getId(), comp.getId());
        claimService.confirm(owner.getId(), hold.id(), "idem-pub-0001");

        MvcResult publicRes = mockMvc.perform(get("/api/components/" + comp.getId()))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.acquiredBy").value(owner.getHandle()))
            .andReturn();
        assertThat(publicRes.getResponse().getContentAsString())
            .doesNotContain(owner.getEmail())
            .doesNotContain(owner.getId().toString());

        String otherToken = jwtService.generateAccessToken(other);
        MvcResult otherClaimsRes = mockMvc.perform(get("/api/me/claims")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + otherToken))
            .andExpect(status().isOk())
            .andReturn();
        assertThat(otherClaimsRes.getResponse().getContentAsString())
            .doesNotContain(hold.id().toString())
            .doesNotContain(owner.getId().toString());
    }

    private User createMember(String prefix) {
        String suffix = UUID.randomUUID().toString().substring(0, 6);
        String handle = (prefix + "_" + suffix).replaceAll("[^a-zA-Z0-9_]", "_");
        if (handle.length() > 20) {
            handle = handle.substring(0, 20);
        }
        return userRepository.save(new User(
            UUID.randomUUID(),
            handle.toLowerCase() + "@example.com",
            handle,
            "$argon2id$v=19$m=19456,t=2,p=1$dummy$dummy",
            Role.MEMBER,
            clock.instant()
        ));
    }

    private Component createComponent(String title, ComponentStatus status, Instant dropAt) {
        return componentRepository.save(new Component(
            UUID.randomUUID(),
            title,
            "Description for " + title,
            new String[] { "ui" },
            ComponentCategory.card,
            status,
            dropAt,
            UUID.randomUUID() + ".jpg",
            UUID.randomUUID() + ".png",
            UUID.randomUUID() + ".zip",
            "0".repeat(64),
            null,
            clock.instant()
        ));
    }
}
