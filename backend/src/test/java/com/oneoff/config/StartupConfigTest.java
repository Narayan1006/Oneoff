package com.oneoff.config;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertThrows;

import org.junit.jupiter.api.Test;

class StartupConfigTest {

    @Test
    void failsWhenJwtSecretMissing() {
        SecretValidationConfig config = new SecretValidationConfig("");
        assertThrows(IllegalStateException.class, config::validateSecrets);
    }

    @Test
    void failsWhenJwtSecretIsPlaceholder() {
        SecretValidationConfig config = new SecretValidationConfig("changeme");
        assertThrows(IllegalStateException.class, config::validateSecrets);
    }

    @Test
    void failsWhenJwtSecretTooShort() {
        SecretValidationConfig config = new SecretValidationConfig("short-secret");
        assertThrows(IllegalStateException.class, config::validateSecrets);
    }

    @Test
    void passesWhenJwtSecretValid() {
        SecretValidationConfig config = new SecretValidationConfig("a-very-strong-random-secret-key-at-least-32-chars");
        assertDoesNotThrow(config::validateSecrets);
    }
}
