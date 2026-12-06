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
        "dev-secret"
    );

    private final String jwtSecret;

    public SecretValidationConfig(@Value("${oneoff.security.jwt-secret:}") String jwtSecret) {
        this.jwtSecret = jwtSecret;
    }

    @PostConstruct
    public void validateSecrets() {
        if (jwtSecret == null || jwtSecret.isBlank()) {
            throw new IllegalStateException("JWT_SECRET environment variable must be set and non-blank.");
        }
        String normalized = jwtSecret.trim().toLowerCase();
        if (FORBIDDEN_PLACEHOLDERS.contains(normalized) || normalized.contains("placeholder")) {
            throw new IllegalStateException("JWT_SECRET must not use a placeholder value.");
        }
        if (jwtSecret.length() < 32) {
            throw new IllegalStateException("JWT_SECRET must be at least 32 characters long.");
        }
    }
}
