package com.oneoff.api;

import com.oneoff.security.AuthenticatedUser;
import com.oneoff.security.RateLimitService;
import com.oneoff.service.AuthService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.util.Arrays;
import java.util.OptionalLong;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/auth")
public class AuthController {

    public static class RateLimitExceededException extends RuntimeException {
        private final long retryAfterSeconds;

        public RateLimitExceededException(long retryAfterSeconds) {
            super("Too many requests. Please try again later.");
            this.retryAfterSeconds = retryAfterSeconds;
        }

        public long getRetryAfterSeconds() { return retryAfterSeconds; }
    }

    public record RegisterRequest(
        @NotBlank @Email @Size(max = 255) String email,
        @NotBlank @Size(min = 3, max = 32) @Pattern(regexp = "^[a-zA-Z0-9_]+$") String username,
        @NotBlank @Size(min = 8, max = 128) String password
    ) {}

    public record RegisterResponse(UUID id, String email, String username, String role) {}

    public record LoginRequest(
        @NotBlank @Email String email,
        @NotBlank @Size(min = 1, max = 128) String password
    ) {}

    public record RefreshRequest(@NotBlank String refreshToken) {}

    public record LogoutRequest(String refreshToken) {}

    public record TokenResponse(String accessToken, String refreshToken, String tokenType, long expiresInSeconds) {}

    private final AuthService authService;
    private final RateLimitService rateLimitService;
    private final int loginMaxRequests;
    private final long loginWindowSeconds;
    private final int loginEmailMaxRequests;
    private final long loginEmailWindowSeconds;
    private final int registerMaxRequests;
    private final long registerWindowSeconds;
    private final Set<String> trustedProxies;

    public AuthController(
        AuthService authService,
        RateLimitService rateLimitService,
        @Value("${oneoff.rate-limit.login.max-requests:10}") int loginMaxRequests,
        @Value("${oneoff.rate-limit.login.window-seconds:60}") long loginWindowSeconds,
        @Value("${oneoff.rate-limit.login-email.max-requests:5}") int loginEmailMaxRequests,
        @Value("${oneoff.rate-limit.login-email.window-seconds:60}") long loginEmailWindowSeconds,
        @Value("${oneoff.rate-limit.register.max-requests:5}") int registerMaxRequests,
        @Value("${oneoff.rate-limit.register.window-seconds:60}") long registerWindowSeconds,
        @Value("${oneoff.security.trusted-proxies:}") String trustedProxiesCsv
    ) {
        this.authService = authService;
        this.rateLimitService = rateLimitService;
        this.loginMaxRequests = loginMaxRequests;
        this.loginWindowSeconds = loginWindowSeconds;
        this.loginEmailMaxRequests = loginEmailMaxRequests;
        this.loginEmailWindowSeconds = loginEmailWindowSeconds;
        this.registerMaxRequests = registerMaxRequests;
        this.registerWindowSeconds = registerWindowSeconds;
        this.trustedProxies = Arrays.stream(trustedProxiesCsv.split(","))
            .map(String::trim)
            .filter(s -> !s.isEmpty())
            .collect(Collectors.toUnmodifiableSet());
    }

    @PostMapping("/register")
    public ResponseEntity<RegisterResponse> register(
        @Valid @RequestBody RegisterRequest request,
        HttpServletRequest httpRequest
    ) {
        enforceRateLimit("register:" + clientIp(httpRequest), registerMaxRequests, registerWindowSeconds);
        var user = authService.register(request.email(), request.username(), request.password());
        return ResponseEntity.status(HttpStatus.CREATED)
            .body(new RegisterResponse(user.getId(), user.getEmail(), user.getUsername(), user.getRole().name()));
    }

    @PostMapping("/login")
    public ResponseEntity<TokenResponse> login(
        @Valid @RequestBody LoginRequest request,
        HttpServletRequest httpRequest
    ) {
        enforceRateLimit("login:" + clientIp(httpRequest), loginMaxRequests, loginWindowSeconds);
        enforceRateLimit("login-email:" + request.email().trim().toLowerCase(), loginEmailMaxRequests, loginEmailWindowSeconds);
        var pair = authService.login(request.email(), request.password());
        return ResponseEntity.ok(new TokenResponse(pair.accessToken(), pair.refreshToken(), "Bearer", pair.expiresInSeconds()));
    }

    @PostMapping("/refresh")
    public ResponseEntity<TokenResponse> refresh(@Valid @RequestBody RefreshRequest request) {
        var pair = authService.refresh(request.refreshToken());
        return ResponseEntity.ok(new TokenResponse(pair.accessToken(), pair.refreshToken(), "Bearer", pair.expiresInSeconds()));
    }

    @PostMapping("/logout")
    public ResponseEntity<Void> logout(
        @AuthenticationPrincipal AuthenticatedUser user,
        @RequestBody(required = false) LogoutRequest request
    ) {
        String token = request == null ? null : request.refreshToken();
        authService.logout(user.id(), token);
        return ResponseEntity.noContent().build();
    }

    private void enforceRateLimit(String key, int maxRequests, long windowSeconds) {
        OptionalLong retryAfter = rateLimitService.tryConsume(key, maxRequests, windowSeconds);
        if (retryAfter.isPresent()) {
            throw new RateLimitExceededException(retryAfter.getAsLong());
        }
    }

    String clientIp(HttpServletRequest request) {
        String remoteAddr = request.getRemoteAddr();
        if (trustedProxies.contains(remoteAddr)) {
            String forwarded = request.getHeader("X-Forwarded-For");
            if (forwarded != null && !forwarded.isBlank()) {
                return forwarded.split(",")[0].trim();
            }
        }
        return remoteAddr;
    }
}
