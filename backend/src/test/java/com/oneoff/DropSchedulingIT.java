package com.oneoff;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.oneoff.domain.Claim;
import com.oneoff.domain.Component;
import com.oneoff.domain.ComponentCategory;
import com.oneoff.domain.ComponentStatus;
import com.oneoff.repository.AdminAuditEventRepository;
import com.oneoff.repository.ClaimRepository;
import com.oneoff.repository.ComponentRepository;
import com.oneoff.service.ComponentService;
import com.oneoff.service.DropScheduler;
import com.oneoff.storage.ImagePreviewProcessor;
import com.oneoff.storage.StorageService;
import com.oneoff.storage.ZipValidator;
import java.nio.file.Files;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import tools.jackson.databind.ObjectMapper;

@SpringBootTest
@AutoConfigureMockMvc
class DropSchedulingIT extends AbstractIntegrationTest {

    static class MutableClock extends Clock {
        private Instant current = Instant.parse("2026-12-06T10:00:00Z");
        @Override public ZoneId getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(ZoneId zone) { return this; }
        @Override public Instant instant() { return current; }
        public void setInstant(Instant instant) { this.current = instant; }
    }

    @TestConfiguration
    static class FixedClockConfig {
        @Bean
        @Primary
        Clock testClock() {
            return new MutableClock();
        }
    }

    @Autowired private MockMvc mockMvc;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private ComponentRepository componentRepository;
    @Autowired private ClaimRepository claimRepository;
    @Autowired private DropScheduler dropScheduler;
    @Autowired private StorageService storageService;
    @Autowired private AdminAuditEventRepository auditEventRepository;
    @Autowired private ZipValidator zipValidator;
    @Autowired private ImagePreviewProcessor imagePreviewProcessor;
    @Autowired private MutableClock clock;
    @Autowired private JdbcTemplate jdbcTemplate;

    @Value("${oneoff.admin.seed.email}")
    private String adminEmail;
    @Value("${oneoff.admin.seed.password}")
    private String adminPassword;

    @BeforeEach
    void resetState() {
        clock.setInstant(Instant.parse("2026-12-06T10:00:00Z"));
        jdbcTemplate.execute("DELETE FROM downloads");
        jdbcTemplate.execute("DELETE FROM deliveries");
        jdbcTemplate.execute("DELETE FROM idempotency_keys");
        jdbcTemplate.execute("DELETE FROM claims");
        componentRepository.deleteAll();
    }

    @Test
    void componentBecomesEffectivelyAvailableExactlyAtDropAtWithoutJob() throws Exception {
        Instant dropAt = Instant.parse("2026-12-06T10:05:00Z");
        Component upcoming = saveComponent("Hero Drop", ComponentCategory.hero, ComponentStatus.UPCOMING, dropAt);

        // 1 nanosecond before dropAt -> still UPCOMING
        clock.setInstant(dropAt.minusNanos(1));
        mockMvc.perform(get("/api/components/" + upcoming.getId()))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.status").value("UPCOMING"));

        // Exactly at dropAt without running scheduler -> effectively AVAILABLE
        clock.setInstant(dropAt);
        mockMvc.perform(get("/api/components/" + upcoming.getId()))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.status").value("AVAILABLE"))
            .andExpect(jsonPath("$.countdownSeconds").isEmpty());
    }

    @Test
    void schedulerFlipsDueUpcomingComponentsToAvailable() {
        Instant dropAt = Instant.parse("2026-12-06T10:05:00Z");
        Component due = saveComponent("Due Drop", ComponentCategory.hero, ComponentStatus.UPCOMING, dropAt);
        clock.setInstant(dropAt);

        int flipped = dropScheduler.flipDueDrops();
        assertThat(flipped).isEqualTo(1);
        assertThat(componentRepository.findById(due.getId()).orElseThrow().getStatus()).isEqualTo(ComponentStatus.AVAILABLE);
    }

    @Test
    void schedulerIsIdempotentWhenRunTwice() {
        Instant dropAt = Instant.parse("2026-12-06T10:05:00Z");
        saveComponent("Due Drop", ComponentCategory.hero, ComponentStatus.UPCOMING, dropAt);
        clock.setInstant(dropAt);

        assertThat(dropScheduler.flipDueDrops()).isEqualTo(1);
        assertThat(dropScheduler.flipDueDrops()).isEqualTo(0);
    }

    @Test
    void schedulerNeverTouchesAcquiredOrAlreadyAvailableRows() {
        Component acquired = saveComponent("Acquired Card", ComponentCategory.card, ComponentStatus.ACQUIRED, Instant.parse("2026-12-05T10:00:00Z"));
        Component avail = saveComponent("Avail Footer", ComponentCategory.footer, ComponentStatus.AVAILABLE, Instant.parse("2026-12-05T10:00:00Z"));

        int flipped = dropScheduler.flipDueDrops();
        assertThat(flipped).isEqualTo(0);
        assertThat(componentRepository.findById(acquired.getId()).orElseThrow().getStatus()).isEqualTo(ComponentStatus.ACQUIRED);
        assertThat(componentRepository.findById(avail.getId()).orElseThrow().getStatus()).isEqualTo(ComponentStatus.AVAILABLE);
    }

    @Test
    void cannotScheduleInThePastReturns422() throws Exception {
        String adminToken = login(adminEmail, adminPassword, "10.2.0.1");
        Component comp = saveComponent("Past Test", ComponentCategory.form, ComponentStatus.UPCOMING, null);

        mockMvc.perform(put("/api/admin/components/" + comp.getId() + "/schedule")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"dropAt\":\"2026-12-06T09:59:59Z\"}"))
            .andExpect(status().isUnprocessableContent());
    }

    @Test
    void cannotRescheduleNonUpcomingComponentReturns409() throws Exception {
        String adminToken = login(adminEmail, adminPassword, "10.2.0.2");
        Component avail = saveComponent("Avail Test", ComponentCategory.form, ComponentStatus.AVAILABLE, Instant.parse("2026-12-06T09:00:00Z"));

        mockMvc.perform(put("/api/admin/components/" + avail.getId() + "/schedule")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"dropAt\":\"2026-12-08T14:30:00Z\"}"))
            .andExpect(status().isConflict());
    }

    @Test
    void cannotRescheduleDbAcquiredComponentReturns409() throws Exception {
        String adminToken = login(adminEmail, adminPassword, "10.2.0.3");
        Component comp = saveComponent("DB Acq", ComponentCategory.hero, ComponentStatus.UPCOMING, Instant.parse("2026-12-07T10:00:00Z"));
        jdbcTemplate.update("UPDATE components SET status = 'ACQUIRED' WHERE id = ?", comp.getId());

        mockMvc.perform(put("/api/admin/components/" + comp.getId() + "/schedule")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"dropAt\":\"2026-12-08T14:30:00Z\"}"))
            .andExpect(status().isConflict());
    }

    @Test
    void nonAdminScheduleEndpointsReturn403AndAnonymousReturns401() throws Exception {
        String memberToken = registerAndLoginMember("10.2.0.4");
        Component comp = saveComponent("Auth Test", ComponentCategory.form, ComponentStatus.UPCOMING, null);

        mockMvc.perform(put("/api/admin/components/" + comp.getId() + "/schedule")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"dropAt\":\"2026-12-07T14:30:00Z\"}"))
            .andExpect(status().isUnauthorized());

        mockMvc.perform(put("/api/admin/components/" + comp.getId() + "/schedule")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + memberToken)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"dropAt\":\"2026-12-07T14:30:00Z\"}"))
            .andExpect(status().isForbidden());

        mockMvc.perform(get("/api/admin/schedule")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + memberToken))
            .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/admin/schedule/auto-assign")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + memberToken))
            .andExpect(status().isForbidden());
    }

    @Test
    void upcomingComponentExposesExactCountdownSeconds() throws Exception {
        Instant dropAt = Instant.parse("2026-12-06T10:05:00Z"); // +300s from 10:00:00Z
        Component comp = saveComponent("Countdown", ComponentCategory.hero, ComponentStatus.UPCOMING, dropAt);

        mockMvc.perform(get("/api/components/" + comp.getId()))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.status").value("UPCOMING"))
            .andExpect(jsonPath("$.countdownSeconds").value(300));
    }

    @Test
    void publicListFiltersByStatusAndCategoryIncludingLazyEffectiveStatus() throws Exception {
        Instant pastDrop = Instant.parse("2026-12-06T10:05:00Z");
        Instant futureDrop = Instant.parse("2026-12-06T12:00:00Z");
        Component lazyAvail = saveComponent("Lazy Hero", ComponentCategory.hero, ComponentStatus.UPCOMING, pastDrop);
        saveComponent("Future Hero", ComponentCategory.hero, ComponentStatus.UPCOMING, futureDrop);
        saveComponent("Lazy Card", ComponentCategory.card, ComponentStatus.UPCOMING, pastDrop);

        clock.setInstant(pastDrop);
        mockMvc.perform(get("/api/components?status=AVAILABLE&category=hero"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.content.length()").value(1))
            .andExpect(jsonPath("$.content[0].id").value(lazyAvail.getId().toString()));
    }

    @Test
    void publicListPaginationAndAutoAssignDeterministic() throws Exception {
        String adminToken = login(adminEmail, adminPassword, "10.2.0.5");
        Component u1 = saveComponent("F1", ComponentCategory.form, ComponentStatus.UPCOMING, null);
        Component u2 = saveComponent("F2", ComponentCategory.form, ComponentStatus.UPCOMING, null);
        Component u3 = saveComponent("F3", ComponentCategory.form, ComponentStatus.UPCOMING, null);

        mockMvc.perform(post("/api/admin/schedule/auto-assign")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.length()").value(3));

        Instant day1Slot = Instant.parse("2026-12-06T14:30:00Z");
        Instant day2Slot = Instant.parse("2026-12-07T14:30:00Z");
        assertThat(componentRepository.findById(u1.getId()).orElseThrow().getDropAt()).isEqualTo(day1Slot);
        assertThat(componentRepository.findById(u2.getId()).orElseThrow().getDropAt()).isEqualTo(day1Slot);
        assertThat(componentRepository.findById(u3.getId()).orElseThrow().getDropAt()).isEqualTo(day2Slot);

        mockMvc.perform(get("/api/components?page=0&size=2"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.content.length()").value(2))
            .andExpect(jsonPath("$.totalElements").value(3));
    }

    private Component saveComponent(String title, ComponentCategory category, ComponentStatus status, Instant dropAt) {
        return componentRepository.save(new Component(
            UUID.randomUUID(),
            title,
            "Description for " + title,
            new String[] { category.name() },
            category,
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

    private String registerAndLoginMember(String ip) throws Exception {
        String email = "m4_" + UUID.randomUUID() + "@example.com";
        String handle = "m4_" + UUID.randomUUID().toString().substring(0, 8);
        mockMvc.perform(post("/api/auth/register")
                .with(req -> { req.setRemoteAddr(ip); return req; })
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"%s\",\"handle\":\"%s\",\"password\":\"StrongPassword123!\"}".formatted(email, handle)))
            .andExpect(status().isCreated());
        return login(email, "StrongPassword123!", ip);
    }

    private String login(String email, String password, String ip) throws Exception {
        MvcResult res = mockMvc.perform(post("/api/auth/login")
                .with(req -> { req.setRemoteAddr(ip); return req; })
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"%s\",\"password\":\"%s\"}".formatted(email, password)))
            .andExpect(status().isOk())
            .andReturn();
        return objectMapper.readTree(res.getResponse().getContentAsString()).get("accessToken").asText();
    }

    @Test
    void feedOrdersLiveByEffectiveDropTimeDescUpcomingByDropAtAscAndAcquiredByConfirmedAtDesc() throws Exception {
        Instant t0 = Instant.parse("2026-12-06T10:00:00Z");
        clock.setInstant(t0);

        // Live now: dropAt=t0-1h vs dropAt=t0-10m (more recent dropAt must come first even if created earlier)
        Component olderDrop = saveWithTimes("Older Live Drop", ComponentStatus.AVAILABLE, t0.minusSeconds(3600), t0.minusSeconds(100));
        Component newerDrop = saveWithTimes("Newer Live Drop", ComponentStatus.AVAILABLE, t0.minusSeconds(600), t0.minusSeconds(500));

        MvcResult liveRes = mockMvc.perform(get("/api/components?status=AVAILABLE&size=10"))
            .andExpect(status().isOk())
            .andReturn();
        var liveIds = extractIds(liveRes);
        assertThat(liveIds).containsExactly(newerDrop.getId(), olderDrop.getId());

        // Dropping soon: dropAt ASC
        Component laterUpcoming = saveWithTimes("Later Upcoming", ComponentStatus.UPCOMING, t0.plusSeconds(7200), t0);
        Component soonerUpcoming = saveWithTimes("Sooner Upcoming", ComponentStatus.UPCOMING, t0.plusSeconds(1800), t0);
        MvcResult upRes = mockMvc.perform(get("/api/components?status=UPCOMING&size=10"))
            .andExpect(status().isOk())
            .andReturn();
        assertThat(extractIds(upRes)).containsExactly(soonerUpcoming.getId(), laterUpcoming.getId());

        // Acquired: confirmedAt DESC (create two claims with different confirmed_at)
        Component firstAcq = saveWithTimes("First Acquired", ComponentStatus.ACQUIRED, t0.minusSeconds(5000), t0.minusSeconds(5000));
        Component secondAcq = saveWithTimes("Second Acquired", ComponentStatus.ACQUIRED, t0.minusSeconds(6000), t0.minusSeconds(6000));
        UUID userId = jdbcTemplate.queryForObject("SELECT id FROM users LIMIT 1", UUID.class);
        Claim c1 = new Claim(UUID.randomUUID(), firstAcq.getId(), userId, t0, t0.minusSeconds(1500));
        c1.markConfirmed(t0.minusSeconds(1200));
        claimRepository.save(c1);
        Claim c2 = new Claim(UUID.randomUUID(), secondAcq.getId(), userId, t0, t0.minusSeconds(100));
        c2.markConfirmed(t0.minusSeconds(60));
        claimRepository.save(c2);
        MvcResult acqRes = mockMvc.perform(get("/api/components?status=ACQUIRED&size=10"))
            .andExpect(status().isOk())
            .andReturn();
        assertThat(extractIds(acqRes)).containsExactly(secondAcq.getId(), firstAcq.getId());
    }

    @Test
    void feedBreaksDropAtTiesDeterministicallyByCreatedAtDescThenIdDesc() throws Exception {
        Instant t0 = Instant.parse("2026-12-06T10:00:00Z");
        clock.setInstant(t0);
        Instant sharedDrop = t0.minusSeconds(600);

        Component createdFirst = saveWithTimes("Tie First", ComponentStatus.AVAILABLE, sharedDrop, t0.minusSeconds(300));
        Component createdSecond = saveWithTimes("Tie Second", ComponentStatus.AVAILABLE, sharedDrop, t0.minusSeconds(100));

        MvcResult res = mockMvc.perform(get("/api/components?status=AVAILABLE&size=10"))
            .andExpect(status().isOk())
            .andReturn();
        assertThat(extractIds(res)).containsExactly(createdSecond.getId(), createdFirst.getId());
    }

    @Test
    void feedPaginationAcrossPageBoundariesNeverDuplicatesOrSkips() throws Exception {
        Instant t0 = Instant.parse("2026-12-06T10:00:00Z");
        clock.setInstant(t0);
        Instant sameDrop = t0.minusSeconds(300);

        Set<UUID> expected = new HashSet<>();
        for (int i = 0; i < 5; i++) {
            expected.add(saveWithTimes("Paged " + i, ComponentStatus.AVAILABLE, sameDrop, t0.minusSeconds(60)).getId());
        }

        List<UUID> seen = new ArrayList<>();
        for (int page = 0; page < 3; page++) {
            MvcResult res = mockMvc.perform(get("/api/components?status=AVAILABLE&page=" + page + "&size=2"))
                .andExpect(status().isOk())
                .andReturn();
            seen.addAll(extractIds(res));
        }
        assertThat(seen).hasSize(5);
        assertThat(new HashSet<>(seen)).isEqualTo(expected);
    }

    @Test
    void componentBecomingLiveAtDropAtMovesToTopOfLiveNow() throws Exception {
        Instant t0 = Instant.parse("2026-12-06T10:00:00Z");
        clock.setInstant(t0);

        Component alreadyLive = saveWithTimes("Already Live", ComponentStatus.AVAILABLE, t0.minusSeconds(1800), t0.minusSeconds(2000));
        Instant futureDrop = t0.plusSeconds(300);
        Component soonLive = saveWithTimes("Just Dropped", ComponentStatus.UPCOMING, futureDrop, t0.minusSeconds(3000));

        clock.setInstant(futureDrop);
        MvcResult res = mockMvc.perform(get("/api/components?status=AVAILABLE&size=10"))
            .andExpect(status().isOk())
            .andReturn();
        assertThat(extractIds(res)).containsExactly(soonLive.getId(), alreadyLive.getId());
    }

    @Test
    void anonymousPreviewReturns404OneNanosecondBeforeDropAt() throws Exception {
        Instant dropAt = Instant.parse("2026-12-06T10:05:00Z");
        Component upcoming = saveUpcomingWithPreview(dropAt);
        clock.setInstant(dropAt.minusNanos(1));

        mockMvc.perform(get("/api/components/" + upcoming.getId() + "/preview"))
            .andExpect(status().isNotFound())
            .andExpect(jsonPath("$.code").value("NOT_FOUND"));
    }

    @Test
    void anonymousPreviewReturns200AtExactDropAtWithoutScheduler() throws Exception {
        Instant dropAt = Instant.parse("2026-12-06T10:05:00Z");
        Component upcoming = saveUpcomingWithPreview(dropAt);
        clock.setInstant(dropAt);

        mockMvc.perform(get("/api/components/" + upcoming.getId() + "/preview"))
            .andExpect(status().isOk())
            .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.header().string(
                HttpHeaders.CACHE_CONTROL, org.hamcrest.Matchers.containsString("no-store")));
    }

    @Test
    void memberPreviewReturns404BeforeDropAtAnd200AtDropAt() throws Exception {
        Instant dropAt = Instant.parse("2026-12-06T10:05:00Z");
        Component upcoming = saveUpcomingWithPreview(dropAt);
        String memberToken = registerAndLoginMember("10.8.8.1", "10.8.8.2");

        clock.setInstant(dropAt.minusNanos(1));
        mockMvc.perform(get("/api/components/" + upcoming.getId() + "/preview")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + memberToken))
            .andExpect(status().isNotFound());

        clock.setInstant(dropAt);
        mockMvc.perform(get("/api/components/" + upcoming.getId() + "/preview")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + memberToken))
            .andExpect(status().isOk());
    }

    @Test
    void adminPreviewReturns200WithNoStoreWhileUpcoming() throws Exception {
        Instant dropAt = Instant.parse("2026-12-06T10:05:00Z");
        Component upcoming = saveUpcomingWithPreview(dropAt);
        clock.setInstant(dropAt.minusNanos(1));
        String adminToken = loginAdmin("10.8.8.3");

        MvcResult adminPrev = mockMvc.perform(get("/api/admin/components/" + upcoming.getId() + "/preview")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
            .andExpect(status().isOk())
            .andReturn();
        assertThat(adminPrev.getResponse().getHeader(HttpHeaders.CACHE_CONTROL)).contains("no-store");

        mockMvc.perform(get("/api/components/" + upcoming.getId())
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.description").value("Secret description"))
            .andExpect(jsonPath("$.previewUrl").value("/api/components/" + upcoming.getId() + "/preview"));
    }

    @Test
    void publicListJsonRedactsUpcomingMetadataAndPreviewUrl() throws Exception {
        Instant dropAt = Instant.parse("2026-12-06T10:05:00Z");
        saveUpcomingWithPreview(dropAt);
        clock.setInstant(dropAt.minusSeconds(1));

        mockMvc.perform(get("/api/components?status=UPCOMING"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.content[0].title").value("Secret Upcoming"))
            .andExpect(jsonPath("$.content[0].category").value("hero"))
            .andExpect(jsonPath("$.content[0].status").value("UPCOMING"))
            .andExpect(jsonPath("$.content[0].dropAt").isNotEmpty())
            .andExpect(jsonPath("$.content[0].previewUrl").doesNotExist())
            .andExpect(jsonPath("$.content[0].description").doesNotExist())
            .andExpect(jsonPath("$.content[0].tags").doesNotExist());
    }

    @Test
    void publicDetailJsonRedactsUpcomingMetadataAndPreviewUrl() throws Exception {
        Instant dropAt = Instant.parse("2026-12-06T10:05:00Z");
        Component upcoming = saveUpcomingWithPreview(dropAt);

        clock.setInstant(dropAt.minusNanos(1));
        mockMvc.perform(get("/api/components/" + upcoming.getId()))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.title").value("Secret Upcoming"))
            .andExpect(jsonPath("$.status").value("UPCOMING"))
            .andExpect(jsonPath("$.previewUrl").doesNotExist())
            .andExpect(jsonPath("$.description").doesNotExist())
            .andExpect(jsonPath("$.tags").doesNotExist());

        clock.setInstant(dropAt);
        mockMvc.perform(get("/api/components/" + upcoming.getId()))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.status").value("AVAILABLE"))
            .andExpect(jsonPath("$.description").value("Secret description"))
            .andExpect(jsonPath("$.previewUrl").value("/api/components/" + upcoming.getId() + "/preview"));
    }

    @Test
    void heldAndAcquiredComponentsRemainUnaffectedByUpcomingRedaction() throws Exception {
        Instant t0 = clock.instant();
        String prevHeld = storageService.savePublicPreview(new byte[] {(byte) 0xFF, (byte) 0xD8, (byte) 0xFF}, ".jpg");
        String prevAcq = storageService.savePublicPreview(new byte[] {(byte) 0xFF, (byte) 0xD8, (byte) 0xFF}, ".jpg");
        Component held = componentRepository.save(new Component(
            UUID.randomUUID(), "Held Item", "Held desc", new String[]{"held"},
            ComponentCategory.card, ComponentStatus.HELD, t0.minusSeconds(60),
            prevHeld, "o.png", "z.zip", "sha", null, t0.minusSeconds(120)
        ));
        Component acquired = componentRepository.save(new Component(
            UUID.randomUUID(), "Acquired Item", "Acquired desc", new String[]{"acq"},
            ComponentCategory.card, ComponentStatus.ACQUIRED, t0.minusSeconds(60),
            prevAcq, "o.png", "z.zip", "sha", null, t0.minusSeconds(120)
        ));

        for (Component c : List.of(held, acquired)) {
            mockMvc.perform(get("/api/components/" + c.getId()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.description").value(c.getDescription()))
                .andExpect(jsonPath("$.previewUrl").value("/api/components/" + c.getId() + "/preview"));
            mockMvc.perform(get("/api/components/" + c.getId() + "/preview"))
                .andExpect(status().isOk());
        }
    }

    private Component saveUpcomingWithPreview(Instant dropAt) throws Exception {
        String previewKey = storageService.savePublicPreview(new byte[] {(byte) 0xFF, (byte) 0xD8, (byte) 0xFF}, ".jpg");
        return componentRepository.save(new Component(
            UUID.randomUUID(), "Secret Upcoming", "Secret description", new String[]{"secret"},
            ComponentCategory.hero, ComponentStatus.UPCOMING, dropAt,
            previewKey, "o.png", "z.zip", "sha", null, dropAt.minusSeconds(3600)
        ));
    }

    private String registerAndLoginMember(String regIp, String loginIp) throws Exception {
        String memberEmail = "red_" + UUID.randomUUID() + "@example.com";
        mockMvc.perform(post("/api/auth/register")
                .header("X-Forwarded-For", regIp)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"%s\",\"handle\":\"red_%s\",\"password\":\"StrongPassword123!\"}"
                    .formatted(memberEmail, UUID.randomUUID().toString().substring(0, 6))))
            .andExpect(status().isCreated());
        MvcResult memLogin = mockMvc.perform(post("/api/auth/login")
                .header("X-Forwarded-For", loginIp)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"%s\",\"password\":\"StrongPassword123!\"}".formatted(memberEmail)))
            .andExpect(status().isOk())
            .andReturn();
        return objectMapper.readTree(memLogin.getResponse().getContentAsString()).get("accessToken").asText();
    }

    private String loginAdmin(String loginIp) throws Exception {
        MvcResult adminLogin = mockMvc.perform(post("/api/auth/login")
                .header("X-Forwarded-For", loginIp)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"%s\",\"password\":\"%s\"}".formatted(adminEmail, adminPassword)))
            .andExpect(status().isOk())
            .andReturn();
        return objectMapper.readTree(adminLogin.getResponse().getContentAsString()).get("accessToken").asText();
    }

    @Test
    void autoAssignWithOneDropPerDayRespectsIstDayBoundary() {
        // 19:30 IST on 2026-12-06 (= 14:00Z), before 20:00 IST (= 14:30Z)
        clock.setInstant(Instant.parse("2026-12-06T14:00:00Z"));
        ComponentService onePerDayService = new ComponentService(
            componentRepository,
            claimRepository,
            auditEventRepository,
            zipValidator,
            imagePreviewProcessor,
            storageService,
            objectMapper,
            clock,
            1,
            "20:00",
            "Asia/Kolkata"
        );

        Component first = saveWithTimes("Day 1", ComponentStatus.UPCOMING, null, clock.instant().minusSeconds(120));
        Component second = saveWithTimes("Day 2", ComponentStatus.UPCOMING, null, clock.instant().minusSeconds(60));

        List<Component> assigned = onePerDayService.autoAssignSchedule();
        assertThat(assigned).hasSize(2);
        Component reloadedFirst = componentRepository.findById(first.getId()).orElseThrow();
        Component reloadedSecond = componentRepository.findById(second.getId()).orElseThrow();
        assertThat(reloadedFirst.getDropAt()).isEqualTo(Instant.parse("2026-12-06T14:30:00Z"));
        assertThat(reloadedSecond.getDropAt()).isEqualTo(Instant.parse("2026-12-07T14:30:00Z"));
    }

    private Component saveWithTimes(String title, ComponentStatus status, Instant dropAt, Instant createdAt) {
        return componentRepository.save(new Component(
            UUID.randomUUID(), title, "Ordering test", new String[]{"test"},
            ComponentCategory.card, status, dropAt,
            "p.jpg", "o.png", "z.zip", "sha", null, createdAt
        ));
    }

    private List<UUID> extractIds(MvcResult res) throws Exception {
        var content = objectMapper.readTree(res.getResponse().getContentAsString()).get("content");
        List<UUID> ids = new ArrayList<>();
        for (var node : content) {
            ids.add(UUID.fromString(node.get("id").asText()));
        }
        return ids;
    }
}
