package com.oneoff.config;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.time.Clock;
import org.junit.jupiter.api.Test;

class LoadTestProfileGuardTest {

    @Test
    void loadtestProfileRefusesToStartWithoutExplicitOptIn() {
        LoadTestSeedConfig disabled = new LoadTestSeedConfig(
            false, 100, 25, "LoadTestPassword123!",
            null, null, null, null, null, null, null, Clock.systemUTC()
        );
        assertThrows(IllegalStateException.class, disabled::verifyExplicitOptIn);

        LoadTestSeedConfig enabled = new LoadTestSeedConfig(
            true, 100, 25, "LoadTestPassword123!",
            null, null, null, null, null, null, null, Clock.systemUTC()
        );
        assertDoesNotThrow(enabled::verifyExplicitOptIn);
    }
}
