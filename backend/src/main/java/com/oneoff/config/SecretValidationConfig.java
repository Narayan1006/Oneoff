package com.oneoff.config;

import jakarta.annotation.PostConstruct;
import java.util.Arrays;
import java.util.Set;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.env.Environment;
import org.springframework.core.env.Profiles;

@Configuration
public class SecretValidationConfig {

    private static final Set<String> FORBIDDEN_PLACEHOLDERS = Set.of(
        "changeme",
        "change-me",
        "secret",
        "default",
        "replace-me",
        "dev-secret",
        "admin",
        "password",
        "admin123"
    );

    private static final Set<String> FORBIDDEN_PROD_PASSWORDS = Set.of(
        "oneoff-local-admin-123",
        "e2e-admin-password-123",
        "oneoff_local_pg_password",
        "e2e_pg_password"
    );

    private final String jwtSecret;
    private final boolean adminSeedEnabled;
    private final String adminPassword;
    private final boolean refreshCookieSecure;
    private final String allowedOriginsCsv;
    private final Environment environment;

    public SecretValidationConfig(
        String jwtSecret,
        boolean adminSeedEnabled,
        String adminPassword
    ) {
        this(jwtSecret, adminSeedEnabled, adminPassword, true, "http://localhost:5173", null);
    }

    @Autowired
    public SecretValidationConfig(
        @Value("${oneoff.security.jwt-secret:}") String jwtSecret,
        @Value("${oneoff.admin.seed.enabled:true}") boolean adminSeedEnabled,
        @Value("${oneoff.admin.seed.password:}") String adminPassword,
        @Value("${oneoff.security.refresh-cookie-secure:true}") boolean refreshCookieSecure,
        @Value("${oneoff.security.allowed-origins:http://localhost:5173}") String allowedOriginsCsv,
        Environment environment
    ) {
        this.jwtSecret = jwtSecret;
        this.adminSeedEnabled = adminSeedEnabled;
        this.adminPassword = adminPassword;
        this.refreshCookieSecure = refreshCookieSecure;
        this.allowedOriginsCsv = allowedOriginsCsv;
        this.environment = environment;
    }

    @PostConstruct
    public void validateSecrets() {
        validateSecretValue("JWT_SECRET", jwtSecret, 32);
        if (adminSeedEnabled) {
            validateSecretValue("ADMIN_PASSWORD", adminPassword, 12);
        }
        boolean hasWildcardOrigin = Arrays.stream(allowedOriginsCsv.split(","))
            .map(String::trim)
            .anyMatch("*"::equals);
        if (hasWildcardOrigin) {
            throw new IllegalStateException("ALLOWED_ORIGINS must not contain wildcard '*' when credentials are enabled.");
        }
        if (environment != null && environment.acceptsProfiles(Profiles.of("prod"))) {
            if (!refreshCookieSecure) {
                throw new IllegalStateException("REFRESH_COOKIE_SECURE=false is forbidden in the prod profile.");
            }
            if (adminSeedEnabled && FORBIDDEN_PROD_PASSWORDS.contains(adminPassword.trim())) {
                throw new IllegalStateException("ADMIN_PASSWORD must not use a local/e2e password in the prod profile.");
            }
        }
    }

    private void validateSecretValue(String name, String value, int minLength) {
        if (value == null || value.isBlank()) {
            throw new IllegalStateException(name + " environment variable must be set and non-blank.");
        }
        String normalized = value.trim().toLowerCase();
        if (FORBIDDEN_PLACEHOLDERS.contains(normalized) || normalized.contains("placeholder")) {
            throw new IllegalStateException(name + " must not use a placeholder value.");
        }
        if (value.length() < minLength) {
            throw new IllegalStateException(name + " must be at least " + minLength + " characters long.");
        }
    }
}
