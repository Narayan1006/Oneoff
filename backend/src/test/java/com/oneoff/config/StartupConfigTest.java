package com.oneoff.config;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertThrows;

import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;

class StartupConfigTest {

    private static final String VALID_JWT = "a-very-strong-random-secret-key-at-least-32-chars";
    private static final String VALID_ADMIN_PW = "StrongAdminPassword123!";

    @Test
    void failsWhenJwtSecretMissing() {
        SecretValidationConfig config = new SecretValidationConfig("", true, VALID_ADMIN_PW);
        assertThrows(IllegalStateException.class, config::validateSecrets);
    }

    @Test
    void failsWhenJwtSecretIsPlaceholder() {
        SecretValidationConfig config = new SecretValidationConfig("changeme", true, VALID_ADMIN_PW);
        assertThrows(IllegalStateException.class, config::validateSecrets);
    }

    @Test
    void failsWhenJwtSecretTooShort() {
        SecretValidationConfig config = new SecretValidationConfig("short-secret", true, VALID_ADMIN_PW);
        assertThrows(IllegalStateException.class, config::validateSecrets);
    }

    @Test
    void failsWhenAdminPasswordMissingOrPlaceholder() {
        SecretValidationConfig missing = new SecretValidationConfig(VALID_JWT, true, "");
        assertThrows(IllegalStateException.class, missing::validateSecrets);

        SecretValidationConfig placeholder = new SecretValidationConfig(VALID_JWT, true, "admin123");
        assertThrows(IllegalStateException.class, placeholder::validateSecrets);
    }

    @Test
    void passesWhenSecretsValid() {
        SecretValidationConfig config = new SecretValidationConfig(VALID_JWT, true, VALID_ADMIN_PW);
        assertDoesNotThrow(config::validateSecrets);
    }

    @Test
    void failsWhenWildcardOriginConfigured() {
        SecretValidationConfig config = new SecretValidationConfig(
            VALID_JWT, true, VALID_ADMIN_PW, true, "*", new MockEnvironment()
        );
        assertThrows(IllegalStateException.class, config::validateSecrets);
    }

    @Test
    void failsInProdWhenRefreshCookieSecureIsFalseOrLocalPasswordUsed() {
        MockEnvironment prodEnv = new MockEnvironment().withProperty("spring.profiles.active", "prod");
        prodEnv.setActiveProfiles("prod");

        SecretValidationConfig insecureCookie = new SecretValidationConfig(
            VALID_JWT, true, VALID_ADMIN_PW, false, "https://oneoff.example.com", prodEnv
        );
        assertThrows(IllegalStateException.class, insecureCookie::validateSecrets);

        SecretValidationConfig localAdminPw = new SecretValidationConfig(
            VALID_JWT, true, "oneoff-local-admin-123", true, "https://oneoff.example.com", prodEnv
        );
        assertThrows(IllegalStateException.class, localAdminPw::validateSecrets);
    }
}
