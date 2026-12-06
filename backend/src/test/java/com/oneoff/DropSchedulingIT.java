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
        jdbcTemplate.execute("DELETE FROM idempotency_keys");
        jdbcTemplate.execute("DELETE FROM claims");
        componentRepository.deleteAll();
    }

    @Test
    void lazyEvaluationCountdownFiltersAndSchedulerIdempotency() throws Exception {
        Instant dropAt = Instant.parse("2026-12-06T10:05:00Z"); // +300s from 10:00:00Z
        Component upcoming = saveComponent("Hero Drop", ComponentCategory.hero, ComponentStatus.UPCOMING, dropAt);
        Component acquired = saveComponent("Acquired Card", ComponentCategory.card, ComponentStatus.ACQUIRED, Instant.parse("2026-12-05T10:00:00Z"));
        Component alreadyAvail = saveComponent("Avail Footer", ComponentCategory.footer, ComponentStatus.AVAILABLE, Instant.parse("2026-12-05T10:00:00Z"));

        // Before dropAt: status is UPCOMING, countdownSeconds is 300
        mockMvc.perform(get("/api/components/" + upcoming.getId()))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.status").value("UPCOMING"))
            .andExpect(jsonPath("$.countdownSeconds").value(300));

        // 1 nanosecond before dropAt: still UPCOMING with countdownSeconds = 0
        clock.setInstant(dropAt.minusNanos(1));
        mockMvc.perform(get("/api/components/" + upcoming.getId()))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.status").value("UPCOMING"))
            .andExpect(jsonPath("$.countdownSeconds").value(0));

        // Advance clock to exact dropAt WITHOUT running scheduler -> effectively AVAILABLE, countdown null
        clock.setInstant(dropAt);
        mockMvc.perform(get("/api/components/" + upcoming.getId()))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.status").value("AVAILABLE"))
            .andExpect(jsonPath("$.countdownSeconds").isEmpty());

        // Filter ?status=AVAILABLE&category=hero finds it lazily
        mockMvc.perform(get("/api/components?status=AVAILABLE&category=hero"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.content[0].id").value(upcoming.getId().toString()));

        // Scheduler flips due UPCOMING to AVAILABLE, is idempotent on 2nd run, and never touches ACQUIRED/AVAILABLE
        int flippedFirst = dropScheduler.flipDueDrops();
        int flippedSecond = dropScheduler.flipDueDrops();
        assertThat(flippedFirst).isGreaterThanOrEqualTo(1);
        assertThat(flippedSecond).isEqualTo(0);

        assertThat(componentRepository.findById(upcoming.getId()).orElseThrow().getStatus()).isEqualTo(ComponentStatus.AVAILABLE);
        assertThat(componentRepository.findById(acquired.getId()).orElseThrow().getStatus()).isEqualTo(ComponentStatus.ACQUIRED);
        assertThat(componentRepository.findById(alreadyAvail.getId()).orElseThrow().getStatus()).isEqualTo(ComponentStatus.AVAILABLE);
    }

    @Test
    void adminScheduleValidationAuthorizationAndAutoAssign() throws Exception {
        String adminToken = login(adminEmail, adminPassword, "10.2.0.1");
        String memberToken = registerAndLoginMember("10.2.0.2");

        Component unscheduled1 = saveComponent("Form One", ComponentCategory.form, ComponentStatus.UPCOMING, null);
        Component unscheduled2 = saveComponent("Form Two", ComponentCategory.form, ComponentStatus.UPCOMING, null);
        Component unscheduled3 = saveComponent("Form Three", ComponentCategory.form, ComponentStatus.UPCOMING, null);
        Component acquired = saveComponent("Locked Hero", ComponentCategory.hero, ComponentStatus.ACQUIRED, Instant.parse("2026-12-01T10:00:00Z"));

        // Non-admin -> 403, anonymous -> 401
        mockMvc.perform(put("/api/admin/components/" + unscheduled1.getId() + "/schedule")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"dropAt\":\"2026-12-07T14:30:00Z\"}"))
            .andExpect(status().isUnauthorized());

        mockMvc.perform(put("/api/admin/components/" + unscheduled1.getId() + "/schedule")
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

        // Cannot schedule in the past -> 422
        mockMvc.perform(put("/api/admin/components/" + unscheduled1.getId() + "/schedule")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"dropAt\":\"2026-12-06T09:59:00Z\"}"))
            .andExpect(status().isUnprocessableContent());

        // Set status directly to ACQUIRED in DB -> reschedule returns 409 and scheduler ignores it
        jdbcTemplate.update("UPDATE components SET status = 'ACQUIRED' WHERE id = ?", acquired.getId());
        mockMvc.perform(put("/api/admin/components/" + acquired.getId() + "/schedule")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"dropAt\":\"2026-12-08T14:30:00Z\"}"))
            .andExpect(status().isConflict());

        // Auto-assign spreads 3 unscheduled components across 2/day at 20:00 IST (14:30 UTC):
        // Day 1 (2026-12-06T14:30:00Z): 2 slots; Day 2 (2026-12-07T14:30:00Z): 1 slot
        mockMvc.perform(post("/api/admin/schedule/auto-assign")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.length()").value(3));

        Instant day1Slot = Instant.parse("2026-12-06T14:30:00Z");
        Instant day2Slot = Instant.parse("2026-12-07T14:30:00Z");
        assertThat(componentRepository.findById(unscheduled1.getId()).orElseThrow().getDropAt()).isEqualTo(day1Slot);
        assertThat(componentRepository.findById(unscheduled2.getId()).orElseThrow().getDropAt()).isEqualTo(day1Slot);
        assertThat(componentRepository.findById(unscheduled3.getId()).orElseThrow().getDropAt()).isEqualTo(day2Slot);

        // GET /api/admin/schedule returns upcoming drops ordered by dropAt
        mockMvc.perform(get("/api/admin/schedule")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$[0].dropAt").value("2026-12-06T14:30:00Z"));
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
