package com.oneoff.config;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.time.Clock;
import org.junit.jupiter.api.Test;

class E2EProfileGuardTest {

    @Test
    void e2eProfileRefusesToStartWithoutExplicitOptIn() {
        E2ESeedConfig disabled = new E2ESeedConfig(
            false, null, null, null, null, null, null, Clock.systemUTC()
        );
        assertThrows(IllegalStateException.class, disabled::verifyExplicitOptIn);

        E2ESeedConfig enabled = new E2ESeedConfig(
            true, null, null, null, null, null, null, Clock.systemUTC()
        );
        assertDoesNotThrow(enabled::verifyExplicitOptIn);
    }
}
