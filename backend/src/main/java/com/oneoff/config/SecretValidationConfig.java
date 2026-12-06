package com.oneoff.config;

import jakarta.annotation.PostConstruct;
import java.util.Set;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Configuration;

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

    private final String jwtSecret;
    private final boolean adminSeedEnabled;
    private final String adminPassword;

    public SecretValidationConfig(
        @Value("${oneoff.security.jwt-secret:}") String jwtSecret,
        @Value("${oneoff.admin.seed.enabled:true}") boolean adminSeedEnabled,
        @Value("${oneoff.admin.seed.password:}") String adminPassword
    ) {
        this.jwtSecret = jwtSecret;
        this.adminSeedEnabled = adminSeedEnabled;
        this.adminPassword = adminPassword;
    }

    @PostConstruct
    public void validateSecrets() {
        validateSecretValue("JWT_SECRET", jwtSecret, 32);
        if (adminSeedEnabled) {
            validateSecretValue("ADMIN_PASSWORD", adminPassword, 12);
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
