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
    private final String adminEmail;
    private final String adminPassword;
    private final boolean refreshCookieSecure;
    private final String allowedOriginsCsv;
    private final boolean e2eEnabled;
    private final boolean loadtestEnabled;
    private final Environment environment;

    public SecretValidationConfig(
        String jwtSecret,
        boolean adminSeedEnabled,
        String adminPassword
    ) {
        this(jwtSecret, adminSeedEnabled, "admin@oneoff.local", adminPassword, true, "http://localhost:5173", false, false, null);
    }

    public SecretValidationConfig(
        String jwtSecret,
        boolean adminSeedEnabled,
        String adminPassword,
        boolean refreshCookieSecure,
        String allowedOriginsCsv,
        boolean e2eEnabled,
        boolean loadtestEnabled,
        Environment environment
    ) {
        this(jwtSecret, adminSeedEnabled, "ops@oneoff-test.com", adminPassword, refreshCookieSecure, allowedOriginsCsv, e2eEnabled, loadtestEnabled, environment);
    }

    @Autowired
    public SecretValidationConfig(
        @Value("${oneoff.security.jwt-secret:}") String jwtSecret,
        @Value("${oneoff.admin.seed.enabled:true}") boolean adminSeedEnabled,
        @Value("${oneoff.admin.seed.email:admin@oneoff.local}") String adminEmail,
        @Value("${oneoff.admin.seed.password:}") String adminPassword,
        @Value("${oneoff.security.refresh-cookie-secure:true}") boolean refreshCookieSecure,
        @Value("${oneoff.security.allowed-origins:http://localhost:5173}") String allowedOriginsCsv,
        @Value("${oneoff.e2e.enabled:false}") boolean e2eEnabled,
        @Value("${oneoff.loadtest.enabled:false}") boolean loadtestEnabled,
        Environment environment
    ) {
        this.jwtSecret = jwtSecret;
        this.adminSeedEnabled = adminSeedEnabled;
        this.adminEmail = adminEmail;
        this.adminPassword = adminPassword;
        this.refreshCookieSecure = refreshCookieSecure;
        this.allowedOriginsCsv = allowedOriginsCsv;
        this.e2eEnabled = e2eEnabled;
        this.loadtestEnabled = loadtestEnabled;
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
            if (environment.acceptsProfiles(Profiles.of("e2e", "loadtest")) || e2eEnabled || loadtestEnabled) {
                throw new IllegalStateException("e2e and loadtest profiles/flags are forbidden in the prod profile.");
            }
            if (!refreshCookieSecure) {
                throw new IllegalStateException("REFRESH_COOKIE_SECURE=false is forbidden in the prod profile.");
            }
            if (adminSeedEnabled && FORBIDDEN_PROD_PASSWORDS.contains(adminPassword.trim())) {
                throw new IllegalStateException("ADMIN_PASSWORD must not use a local/e2e password in the prod profile.");
            }
            if (adminSeedEnabled) {
                validateProdAdminEmail(adminEmail);
            }
        }
    }

    private void validateProdAdminEmail(String email) {
        if (email == null || email.isBlank()) {
            throw new IllegalStateException("ADMIN_EMAIL must be set and non-blank in the prod profile.");
        }
        String normalized = email.trim().toLowerCase();
        if ("admin@oneoff.local".equals(normalized)
            || "admin@example.com".equals(normalized)
            || normalized.endsWith(".local")
            || normalized.contains("placeholder")
            || normalized.contains("replace")) {
            throw new IllegalStateException("ADMIN_EMAIL must not use a placeholder, admin@oneoff.local, or *.local domain in the prod profile.");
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
