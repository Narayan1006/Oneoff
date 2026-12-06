package com.oneoff.security;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import org.junit.jupiter.api.Test;

class RateLimitServiceTest {

    static class MutableClock extends Clock {
        private Instant current = Instant.parse("2026-12-06T10:00:00Z");
        @Override public ZoneId getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(ZoneId zone) { return this; }
        @Override public Instant instant() { return current; }
        void advanceSeconds(long s) { current = current.plusSeconds(s); }
    }

    @Test
    void evictsExpiredEntriesAndCapsMapSize() {
        MutableClock clock = new MutableClock();
        RateLimitService service = new RateLimitService(clock, 3);

        service.tryConsume("k1", 5, 60);
        service.tryConsume("k2", 5, 60);
        service.tryConsume("k3", 5, 60);
        assertThat(service.bucketCount()).isEqualTo(3);

        // Advance past 60s window so k1..k3 expire, then add k4 -> expired keys evicted
        clock.advanceSeconds(61);
        service.tryConsume("k4", 5, 60);
        assertThat(service.bucketCount()).isEqualTo(1);

        // Add active keys beyond maxKeys=3 -> bounded to <= 3
        service.tryConsume("k5", 5, 60);
        service.tryConsume("k6", 5, 60);
        service.tryConsume("k7", 5, 60);
        assertThat(service.bucketCount()).isLessThanOrEqualTo(3);
    }
}
