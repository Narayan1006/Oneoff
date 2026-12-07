package com.oneoff.api;

import com.oneoff.security.AuthenticatedUser;
import com.oneoff.security.ClientIpResolver;
import com.oneoff.security.RateLimitService;
import com.oneoff.service.AuthService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.net.URI;
import java.util.Arrays;
import java.util.OptionalLong;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseCookie;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.CookieValue;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/auth")
public class AuthController {

    public static final String REFRESH_COOKIE_NAME = "oneoff_refresh";
    public static final String CSRF_HEADER = "X-OneOff-Refresh";

    public static class RateLimitExceededException extends RuntimeException {
        private final long retryAfterSeconds;

        public RateLimitExceededException(long retryAfterSeconds) {
            super("Too many requests. Please try again later.");
            this.retryAfterSeconds = retryAfterSeconds;
        }

        public long getRetryAfterSeconds() { return retryAfterSeconds; }
    }

    public static class CsrfForbiddenException extends RuntimeException {
        public CsrfForbiddenException(String message) { super(message); }
    }

    public record RegisterRequest(
        @NotBlank @Email @Size(max = 255) String email,
        @NotBlank @Size(min = 3, max = 20) @Pattern(regexp = "^[a-zA-Z0-9_]+$") String handle,
        @NotBlank @Size(min = 8, max = 128) String password
    ) {}

    public record RegisterResponse(UUID id, String email, String handle, String role) {}

    public record LoginRequest(
        @NotBlank @Email String email,
        @NotBlank @Size(min = 1, max = 128) String password
    ) {}

    public record RefreshRequest(@NotBlank String refreshToken) {}

    public record LogoutRequest(String refreshToken) {}

    public record TokenResponse(String accessToken, String tokenType, long expiresInSeconds) {}

    private final AuthService authService;
    private final RateLimitService rateLimitService;
    private final int loginMaxRequests;
    private final long loginWindowSeconds;
    private final int loginEmailMaxRequests;
    private final long loginEmailWindowSeconds;
    private final int registerMaxRequests;
    private final long registerWindowSeconds;
    private final ClientIpResolver clientIpResolver;
    private final long jwtRefreshTtlSeconds;
    private final boolean refreshCookieSecure;
    private final Set<String> allowedOrigins;

    public AuthController(
        AuthService authService,
        RateLimitService rateLimitService,
        int loginMaxRequests,
        long loginWindowSeconds,
        int loginEmailMaxRequests,
        long loginEmailWindowSeconds,
        int registerMaxRequests,
        long registerWindowSeconds,
        String trustedProxiesCsv
    ) {
        this(
            authService,
            rateLimitService,
            loginMaxRequests,
            loginWindowSeconds,
            loginEmailMaxRequests,
            loginEmailWindowSeconds,
            registerMaxRequests,
            registerWindowSeconds,
            new ClientIpResolver(trustedProxiesCsv),
            604800L,
            true,
            "http://localhost:5173"
        );
    }

    @Autowired
    public AuthController(
        AuthService authService,
        RateLimitService rateLimitService,
        @Value("${oneoff.rate-limit.login.max-requests:10}") int loginMaxRequests,
        @Value("${oneoff.rate-limit.login.window-seconds:60}") long loginWindowSeconds,
        @Value("${oneoff.rate-limit.login-email.max-requests:5}") int loginEmailMaxRequests,
        @Value("${oneoff.rate-limit.login-email.window-seconds:60}") long loginEmailWindowSeconds,
        @Value("${oneoff.rate-limit.register.max-requests:5}") int registerMaxRequests,
        @Value("${oneoff.rate-limit.register.window-seconds:60}") long registerWindowSeconds,
        ClientIpResolver clientIpResolver,
        @Value("${oneoff.security.jwt-refresh-ttl-seconds:604800}") long jwtRefreshTtlSeconds,
        @Value("${oneoff.security.refresh-cookie-secure:true}") boolean refreshCookieSecure,
        @Value("${oneoff.security.allowed-origins:http://localhost:5173}") String allowedOriginsCsv
    ) {
        this.authService = authService;
        this.rateLimitService = rateLimitService;
        this.loginMaxRequests = loginMaxRequests;
        this.loginWindowSeconds = loginWindowSeconds;
        this.loginEmailMaxRequests = loginEmailMaxRequests;
        this.loginEmailWindowSeconds = loginEmailWindowSeconds;
        this.registerMaxRequests = registerMaxRequests;
        this.registerWindowSeconds = registerWindowSeconds;
        this.clientIpResolver = clientIpResolver;
        this.jwtRefreshTtlSeconds = jwtRefreshTtlSeconds;
        this.refreshCookieSecure = refreshCookieSecure;
        this.allowedOrigins = Arrays.stream(allowedOriginsCsv.split(","))
            .map(String::trim)
            .filter(s -> !s.isEmpty())
            .collect(Collectors.toSet());
    }

    @PostMapping("/register")
    public ResponseEntity<TokenResponse> register(
        @Valid @RequestBody RegisterRequest request,
        HttpServletRequest httpRequest
    ) {
        enforceRateLimit("register:" + clientIp(httpRequest), registerMaxRequests, registerWindowSeconds);
        var user = authService.register(request.email(), request.handle(), request.password());
        var pair = authService.issueTokenPairForUser(user);
        return ResponseEntity.status(HttpStatus.CREATED)
            .header(HttpHeaders.SET_COOKIE, buildRefreshCookie(pair.refreshToken(), jwtRefreshTtlSeconds).toString())
            .body(new TokenResponse(pair.accessToken(), "Bearer", pair.expiresInSeconds()));
    }

    @PostMapping("/login")
    public ResponseEntity<TokenResponse> login(
        @Valid @RequestBody LoginRequest request,
        HttpServletRequest httpRequest
    ) {
        enforceRateLimit("login:" + clientIp(httpRequest), loginMaxRequests, loginWindowSeconds);
        enforceRateLimit("login-email:" + request.email().trim().toLowerCase(), loginEmailMaxRequests, loginEmailWindowSeconds);
        var pair = authService.login(request.email(), request.password());
        return ResponseEntity.ok()
            .header(HttpHeaders.SET_COOKIE, buildRefreshCookie(pair.refreshToken(), jwtRefreshTtlSeconds).toString())
            .body(new TokenResponse(pair.accessToken(), "Bearer", pair.expiresInSeconds()));
    }

    @PostMapping("/refresh")
    public ResponseEntity<TokenResponse> refresh(
        @CookieValue(name = REFRESH_COOKIE_NAME, required = false) String refreshCookie,
        HttpServletRequest httpRequest
    ) {
        validateCsrf(httpRequest);
        if (refreshCookie == null || refreshCookie.isBlank()) {
            throw new AuthService.UnauthorizedException("Missing refresh token.");
        }
        var pair = authService.refresh(refreshCookie);
        return ResponseEntity.ok()
            .header(HttpHeaders.SET_COOKIE, buildRefreshCookie(pair.refreshToken(), jwtRefreshTtlSeconds).toString())
            .body(new TokenResponse(pair.accessToken(), "Bearer", pair.expiresInSeconds()));
    }

    @PostMapping("/logout")
    public ResponseEntity<Void> logout(
        @AuthenticationPrincipal AuthenticatedUser user,
        @CookieValue(name = REFRESH_COOKIE_NAME, required = false) String refreshCookie,
        HttpServletRequest httpRequest
    ) {
        validateCsrf(httpRequest);
        if (user == null && (refreshCookie == null || refreshCookie.isBlank())) {
            throw new AuthService.UnauthorizedException("Authentication required.");
        }
        if (user != null) {
            authService.logout(user.id(), refreshCookie);
        } else {
            authService.logoutByRefreshToken(refreshCookie);
        }
        return ResponseEntity.noContent()
            .header(HttpHeaders.SET_COOKIE, buildRefreshCookie("", 0).toString())
            .build();
    }

    private ResponseCookie buildRefreshCookie(String value, long maxAgeSeconds) {
        return ResponseCookie.from(REFRESH_COOKIE_NAME, value)
            .httpOnly(true)
            .secure(refreshCookieSecure)
            .sameSite("Strict")
            .path("/api/auth")
            .maxAge(maxAgeSeconds)
            .build();
    }

    private void validateCsrf(HttpServletRequest request) {
        String customHeader = request.getHeader(CSRF_HEADER);
        if (!"1".equals(customHeader)) {
            throw new CsrfForbiddenException("Missing or invalid X-OneOff-Refresh header.");
        }
        String candidate = request.getHeader("Origin");
        if (candidate == null || candidate.isBlank()) {
            String referer = request.getHeader("Referer");
            if (referer != null && !referer.isBlank()) {
                try {
                    URI uri = URI.create(referer);
                    if (uri.getScheme() != null && uri.getHost() != null) {
                        candidate = uri.getPort() == -1
                            ? uri.getScheme() + "://" + uri.getHost()
                            : uri.getScheme() + "://" + uri.getHost() + ":" + uri.getPort();
                    }
                } catch (IllegalArgumentException ignored) {
                    candidate = null;
                }
            }
        }
        if (candidate == null || !allowedOrigins.contains(candidate)) {
            throw new CsrfForbiddenException("Origin is not allowed for cookie auth.");
        }
    }

    private void enforceRateLimit(String key, int maxRequests, long windowSeconds) {
        OptionalLong retryAfter = rateLimitService.tryConsume(key, maxRequests, windowSeconds);
        if (retryAfter.isPresent()) {
            throw new RateLimitExceededException(retryAfter.getAsLong());
        }
    }

    String clientIp(HttpServletRequest request) {
        return clientIpResolver.resolve(request);
    }
}
