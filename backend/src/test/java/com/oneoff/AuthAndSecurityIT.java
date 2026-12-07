package com.oneoff;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.containsString;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import com.oneoff.repository.RefreshTokenRepository;
import com.oneoff.security.JwtService;
import com.oneoff.service.AuthService;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Date;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

@SpringBootTest
@AutoConfigureMockMvc
@ExtendWith(OutputCaptureExtension.class)
class AuthAndSecurityIT extends AbstractIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private RefreshTokenRepository refreshTokenRepository;

    @Autowired
    private AuthService authService;

    @Value("${oneoff.security.jwt-secret}")
    private String jwtSecret;

    @Value("${oneoff.admin.seed.email}")
    private String adminEmail;

    @Value("${oneoff.admin.seed.password}")
    private String adminPassword;

    @Test
    void registerIgnoresRoleAndHandlesDuplicateEmailSafely() throws Exception {
        String email = "reg_" + UUID.randomUUID() + "@example.com";
        String username = "user_" + UUID.randomUUID().toString().substring(0, 8);
        String payload = """
            {"email":"%s","handle":"%s","password":"StrongPassword123!","role":"ADMIN"}
            """.formatted(email, username);

        MvcResult res = mockMvc.perform(post("/api/auth/register")
                .with(remoteAddr("10.0.0.1"))
                .contentType(MediaType.APPLICATION_JSON)
                .content(payload))
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.accessToken").isNotEmpty())
            .andExpect(jsonPath("$.tokenType").value("Bearer"))
            .andExpect(jsonPath("$.refreshToken").doesNotExist())
            .andExpect(jsonPath("$.passwordHash").doesNotExist())
            .andReturn();

        String regCookie = res.getResponse().getHeader(HttpHeaders.SET_COOKIE);
        assertThat(regCookie).contains("oneoff_refresh=").contains("HttpOnly").contains("Secure")
            .contains("SameSite=Strict").contains("Path=/api/auth").contains("Max-Age=604800");
        assertThat(res.getResponse().getContentAsString()).doesNotContain("StrongPassword123!");

        // Verify role in /api/me is MEMBER
        String regAccess = objectMapper.readTree(res.getResponse().getContentAsString()).get("accessToken").asText();
        mockMvc.perform(get("/api/me").header(HttpHeaders.AUTHORIZATION, "Bearer " + regAccess))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.role").value("MEMBER"));

        mockMvc.perform(post("/api/auth/register")
                .with(remoteAddr("10.0.0.2"))
                .contentType(MediaType.APPLICATION_JSON)
                .content(payload))
            .andExpect(status().isConflict())
            .andExpect(jsonPath("$.code").value("CONFLICT"));
    }

    @Test
    void loginGenericErrorAndAccessMeAndNoSecretsLogged(CapturedOutput output) throws Exception {
        String email = "login_" + UUID.randomUUID() + "@example.com";
        String username = "lu_" + UUID.randomUUID().toString().substring(0, 8);
        String password = "SuperSecretPassword99!";

        registerMember(email, username, password, "10.0.1.1");

        // Unknown email and wrong password must return identical generic 401 message
        String unknownMsg = mockMvc.perform(post("/api/auth/login")
                .with(remoteAddr("10.0.1.2"))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"nobody@example.com\",\"password\":\"wrong\"}"))
            .andExpect(status().isUnauthorized())
            .andExpect(jsonPath("$.code").value("UNAUTHORIZED"))
            .andReturn().getResponse().getContentAsString();

        String wrongPwMsg = mockMvc.perform(post("/api/auth/login")
                .with(remoteAddr("10.0.1.3"))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"%s\",\"password\":\"wrong\"}".formatted(email)))
            .andExpect(status().isUnauthorized())
            .andExpect(jsonPath("$.code").value("UNAUTHORIZED"))
            .andReturn().getResponse().getContentAsString();

        assertThat(objectMapper.readTree(unknownMsg).get("message").asText())
            .isEqualTo(objectMapper.readTree(wrongPwMsg).get("message").asText());

        // Valid login + GET /api/me + cookie flags check
        MvcResult loginRes = mockMvc.perform(post("/api/auth/login")
                .with(remoteAddr("10.0.1.4"))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"%s\",\"password\":\"%s\"}".formatted(email, password)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.refreshToken").doesNotExist())
            .andReturn();
        JsonNode tokens = objectMapper.readTree(loginRes.getResponse().getContentAsString());
        String accessToken = tokens.get("accessToken").asText();
        String setCookie = loginRes.getResponse().getHeader(HttpHeaders.SET_COOKIE);
        assertThat(setCookie).contains("oneoff_refresh=").contains("HttpOnly").contains("Secure")
            .contains("SameSite=Strict").contains("Path=/api/auth").contains("Max-Age=604800");
        assertThat(setCookie).doesNotContain(accessToken);
        String refreshToken = extractRefreshCookieValue(loginRes);

        mockMvc.perform(get("/api/me")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + accessToken))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.handle").value(username))
            .andExpect(jsonPath("$.role").value("MEMBER"));

        assertThat(output.getAll()).doesNotContain(password);
        assertThat(output.getAll()).doesNotContain(jwtSecret);
        assertThat(output.getAll()).doesNotContain(accessToken);
        assertThat(output.getAll()).doesNotContain(refreshToken);
    }

    @Test
    void tokenValidationExpiredTamperedAndTypeChecks() throws Exception {
        String email = "tok_" + UUID.randomUUID() + "@example.com";
        String username = "tu_" + UUID.randomUUID().toString().substring(0, 8);
        registerMember(email, username, "StrongPassword123!", "10.0.2.1");
        MvcResult loginRes = loginResult(email, "StrongPassword123!", "10.0.2.2");
        JsonNode tokens = objectMapper.readTree(loginRes.getResponse().getContentAsString());

        String accessToken = tokens.get("accessToken").asText();
        String refreshToken = extractRefreshCookieValue(loginRes);

        // Missing token -> 401
        mockMvc.perform(get("/api/me"))
            .andExpect(status().isUnauthorized())
            .andExpect(jsonPath("$.code").value("UNAUTHORIZED"));

        // Tampered token -> 401
        String tampered = accessToken.substring(0, accessToken.length() - 4) + "XXXX";
        mockMvc.perform(get("/api/me")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + tampered))
            .andExpect(status().isUnauthorized())
            .andExpect(jsonPath("$.code").value("UNAUTHORIZED"));

        // Expired token -> 401
        String expired = Jwts.builder()
            .subject(UUID.randomUUID().toString())
            .claim(JwtService.CLAIM_TYPE, JwtService.TYPE_ACCESS)
            .claim(JwtService.CLAIM_USERNAME, username)
            .claim(JwtService.CLAIM_ROLE, "MEMBER")
            .issuedAt(Date.from(Instant.now().minusSeconds(120)))
            .expiration(Date.from(Instant.now().minusSeconds(60)))
            .signWith(Keys.hmacShaKeyFor(jwtSecret.getBytes(StandardCharsets.UTF_8)))
            .compact();
        mockMvc.perform(get("/api/me")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + expired))
            .andExpect(status().isUnauthorized());

        // Refresh token rejected as access token -> 401
        mockMvc.perform(get("/api/me")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + refreshToken))
            .andExpect(status().isUnauthorized());

        // Access token rejected as refresh token -> 401
        mockMvc.perform(post("/api/auth/refresh")
                .header("X-OneOff-Refresh", "1")
                .header("Origin", "http://localhost:5173")
                .cookie(new jakarta.servlet.http.Cookie("oneoff_refresh", accessToken)))
            .andExpect(status().isUnauthorized());
    }

    @Test
    void refreshRotationReuseDetectionCsrfAndLogout() throws Exception {
        String email = "rot_" + UUID.randomUUID() + "@example.com";
        String username = "ru_" + UUID.randomUUID().toString().substring(0, 8);
        registerMember(email, username, "StrongPassword123!", "10.0.3.1");
        MvcResult login1 = loginResult(email, "StrongPassword123!", "10.0.3.2");
        String refresh1 = extractRefreshCookieValue(login1);

        // Missing X-OneOff-Refresh header -> 403 CSRF_FORBIDDEN
        mockMvc.perform(post("/api/auth/refresh")
                .header("Origin", "http://localhost:5173")
                .cookie(new jakarta.servlet.http.Cookie("oneoff_refresh", refresh1)))
            .andExpect(status().isForbidden())
            .andExpect(jsonPath("$.code").value("CSRF_FORBIDDEN"));

        // Foreign Origin -> 403
        mockMvc.perform(post("/api/auth/refresh")
                .header("X-OneOff-Refresh", "1")
                .header("Origin", "https://evil.example.com")
                .cookie(new jakarta.servlet.http.Cookie("oneoff_refresh", refresh1)))
            .andExpect(status().isForbidden());

        // Rotate refresh1 -> refresh2
        MvcResult rotRes = mockMvc.perform(post("/api/auth/refresh")
                .header("X-OneOff-Refresh", "1")
                .header("Origin", "http://localhost:5173")
                .cookie(new jakarta.servlet.http.Cookie("oneoff_refresh", refresh1)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.refreshToken").doesNotExist())
            .andReturn();
        String refresh2 = extractRefreshCookieValue(rotRes);
        assertThat(refresh2).isNotEqualTo(refresh1);

        // Reuse of already-rotated refresh1 -> 401 AND revokes refresh2 as well
        mockMvc.perform(post("/api/auth/refresh")
                .header("X-OneOff-Refresh", "1")
                .header("Origin", "http://localhost:5173")
                .cookie(new jakarta.servlet.http.Cookie("oneoff_refresh", refresh1)))
            .andExpect(status().isUnauthorized());

        mockMvc.perform(post("/api/auth/refresh")
                .header("X-OneOff-Refresh", "1")
                .header("Origin", "http://localhost:5173")
                .cookie(new jakarta.servlet.http.Cookie("oneoff_refresh", refresh2)))
            .andExpect(status().isUnauthorized());

        // Login again, then logout revokes the new refresh token and clears cookie
        MvcResult login3 = loginResult(email, "StrongPassword123!", "10.0.3.3");
        String access3 = objectMapper.readTree(login3.getResponse().getContentAsString()).get("accessToken").asText();
        String refresh3 = extractRefreshCookieValue(login3);
        MvcResult logoutRes = mockMvc.perform(post("/api/auth/logout")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + access3)
                .header("X-OneOff-Refresh", "1")
                .header("Origin", "http://localhost:5173")
                .cookie(new jakarta.servlet.http.Cookie("oneoff_refresh", refresh3)))
            .andExpect(status().isNoContent())
            .andReturn();
        assertThat(logoutRes.getResponse().getHeader(HttpHeaders.SET_COOKIE))
            .contains("oneoff_refresh=").contains("Max-Age=0");

        mockMvc.perform(post("/api/auth/refresh")
                .header("X-OneOff-Refresh", "1")
                .header("Origin", "http://localhost:5173")
                .cookie(new jakarta.servlet.http.Cookie("oneoff_refresh", refresh3)))
            .andExpect(status().isUnauthorized());
    }

    @Test
    void roleAuthorizationMemberGets403AndAdminGets200() throws Exception {
        String email = "mem_" + UUID.randomUUID() + "@example.com";
        String username = "mu_" + UUID.randomUUID().toString().substring(0, 8);
        registerMember(email, username, "StrongPassword123!", "10.0.4.1");
        JsonNode memberTokens = loginUser(email, "StrongPassword123!", "10.0.4.2");

        mockMvc.perform(get("/api/admin/ping"))
            .andExpect(status().isUnauthorized());

        mockMvc.perform(get("/api/admin/ping")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + memberTokens.get("accessToken").asText()))
            .andExpect(status().isForbidden())
            .andExpect(jsonPath("$.code").value("FORBIDDEN"));

        JsonNode adminTokens = loginUser(adminEmail, adminPassword, "10.0.4.3");
        mockMvc.perform(get("/api/admin/ping")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminTokens.get("accessToken").asText()))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.status").value("admin-ok"));
    }

    @Test
    void parallelRefreshCallsWithSameTokenAllowExactlyOneAndTriggerReuseDetection() throws Exception {
        String email = "par_" + UUID.randomUUID() + "@example.com";
        String username = "pu_" + UUID.randomUUID().toString().substring(0, 8);
        registerMember(email, username, "StrongPassword123!", "10.0.6.1");
        MvcResult loginPar = loginResult(email, "StrongPassword123!", "10.0.6.2");
        String sharedRefresh = extractRefreshCookieValue(loginPar);

        CountDownLatch ready = new CountDownLatch(2);
        CountDownLatch start = new CountDownLatch(1);
        AtomicInteger successes = new AtomicInteger(0);
        AtomicInteger failures = new AtomicInteger(0);
        String[] winnerRefresh = new String[1];

        try (ExecutorService pool = Executors.newFixedThreadPool(2)) {
            Future<?> f1 = pool.submit(() -> runParallelRefresh(sharedRefresh, ready, start, successes, failures, winnerRefresh));
            Future<?> f2 = pool.submit(() -> runParallelRefresh(sharedRefresh, ready, start, successes, failures, winnerRefresh));
            ready.await();
            start.countDown();
            f1.get();
            f2.get();
        }

        assertThat(successes.get()).isEqualTo(1);
        assertThat(failures.get()).isEqualTo(1);
        // Reuse detection from the losing thread must have revoked the winner's token too
        mockMvc.perform(post("/api/auth/refresh")
                .header("X-OneOff-Refresh", "1")
                .header("Origin", "http://localhost:5173")
                .cookie(new jakarta.servlet.http.Cookie("oneoff_refresh", winnerRefresh[0])))
            .andExpect(status().isUnauthorized());
    }

    private void runParallelRefresh(
        String refreshToken,
        CountDownLatch ready,
        CountDownLatch start,
        AtomicInteger successes,
        AtomicInteger failures,
        String[] winnerRefresh
    ) {
        try {
            ready.countDown();
            start.await();
            var pair = authService.refresh(refreshToken);
            winnerRefresh[0] = pair.refreshToken();
            successes.incrementAndGet();
        } catch (AuthService.UnauthorizedException ex) {
            failures.incrementAndGet();
        } catch (Exception e) {
            throw new RuntimeException(e);
        }
    }

    @Test
    void rateLimitOnLoginAndRegisterAndSpoofedHeaderProtection() throws Exception {
        // Spoofed X-Forwarded-For must NOT bypass rate limit when trusted-proxies is empty
        String regIp = "10.0.5.1";
        for (int i = 0; i < 5; i++) {
            mockMvc.perform(post("/api/auth/register")
                    .with(remoteAddr(regIp))
                    .header("X-Forwarded-For", "192.0.2." + i)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"email\":\"rl%d@example.com\",\"handle\":\"rluser%d\",\"password\":\"StrongPassword123!\"}".formatted(i, i)))
                .andExpect(status().isCreated());
        }
        mockMvc.perform(post("/api/auth/register")
                .with(remoteAddr(regIp))
                .header("X-Forwarded-For", "192.0.2.99")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"rl99@example.com\",\"handle\":\"rluser99\",\"password\":\"StrongPassword123!\"}"))
            .andExpect(status().isTooManyRequests())
            .andExpect(header().exists(HttpHeaders.RETRY_AFTER))
            .andExpect(jsonPath("$.code").value("RATE_LIMITED"));

        // Per-IP login rate limit
        String loginIp = "10.0.5.2";
        for (int i = 0; i < 10; i++) {
            mockMvc.perform(post("/api/auth/login")
                    .with(remoteAddr(loginIp))
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"email\":\"nobody%d@example.com\",\"password\":\"wrong\"}".formatted(i)))
                .andExpect(status().isUnauthorized());
        }
        mockMvc.perform(post("/api/auth/login")
                .with(remoteAddr(loginIp))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"nobody99@example.com\",\"password\":\"wrong\"}"))
            .andExpect(status().isTooManyRequests())
            .andExpect(header().exists(HttpHeaders.RETRY_AFTER))
            .andExpect(jsonPath("$.code").value("RATE_LIMITED"));

        // Per-email login throttle across different IPs
        String targetEmail = "victim_" + UUID.randomUUID() + "@example.com";
        for (int i = 0; i < 5; i++) {
            mockMvc.perform(post("/api/auth/login")
                    .with(remoteAddr("10.0.7." + i))
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"email\":\"%s\",\"password\":\"wrong\"}".formatted(targetEmail)))
                .andExpect(status().isUnauthorized());
        }
        mockMvc.perform(post("/api/auth/login")
                .with(remoteAddr("10.0.7.99"))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"%s\",\"password\":\"wrong\"}".formatted(targetEmail)))
            .andExpect(status().isTooManyRequests())
            .andExpect(header().exists(HttpHeaders.RETRY_AFTER));
    }

    private static RequestPostProcessor remoteAddr(String ip) {
        return request -> {
            request.setRemoteAddr(ip);
            return request;
        };
    }

    private void registerMember(String email, String username, String password, String ip) throws Exception {
        mockMvc.perform(post("/api/auth/register")
                .with(remoteAddr(ip))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"%s\",\"handle\":\"%s\",\"password\":\"%s\"}".formatted(email, username, password)))
            .andExpect(status().isCreated());
    }

    private MvcResult loginResult(String email, String password, String ip) throws Exception {
        return mockMvc.perform(post("/api/auth/login")
                .with(remoteAddr(ip))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"%s\",\"password\":\"%s\"}".formatted(email, password)))
            .andExpect(status().isOk())
            .andReturn();
    }

    private JsonNode loginUser(String email, String password, String ip) throws Exception {
        MvcResult res = loginResult(email, password, ip);
        return objectMapper.readTree(res.getResponse().getContentAsString());
    }

    private String extractRefreshCookieValue(MvcResult res) {
        String header = res.getResponse().getHeader(HttpHeaders.SET_COOKIE);
        assertThat(header).isNotBlank();
        for (String part : header.split(";")) {
            String trimmed = part.trim();
            if (trimmed.startsWith("oneoff_refresh=")) {
                return trimmed.substring("oneoff_refresh=".length());
            }
        }
        throw new AssertionError("Missing oneoff_refresh cookie in Set-Cookie: " + header);
    }
}
