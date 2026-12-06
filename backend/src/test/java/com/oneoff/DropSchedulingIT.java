package com.oneoff;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.oneoff.domain.Component;
import com.oneoff.domain.ComponentCategory;
import com.oneoff.domain.ComponentStatus;
import com.oneoff.repository.ComponentRepository;
import com.oneoff.service.DropScheduler;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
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
    @Autowired private DropScheduler dropScheduler;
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
}
