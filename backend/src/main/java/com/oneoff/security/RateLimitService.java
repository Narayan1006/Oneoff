package com.oneoff.security;

import java.time.Clock;
import java.time.Instant;
import java.util.Deque;
import java.util.OptionalLong;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentLinkedDeque;
import org.springframework.stereotype.Service;

/**
 * In-memory sliding-window rate limiter.
 * Single-instance only; replace with Redis-backed buckets in multi-instance production.
 */
@Service
public class RateLimitService {

    private final ConcurrentHashMap<String, Deque<Instant>> buckets = new ConcurrentHashMap<>();
    private final Clock clock;

    public RateLimitService(Clock clock) {
        this.clock = clock;
    }

    public OptionalLong tryConsume(String key, int maxRequests, long windowSeconds) {
        Instant now = clock.instant();
        Instant cutoff = now.minusSeconds(windowSeconds);
        Deque<Instant> timestamps = buckets.computeIfAbsent(key, k -> new ConcurrentLinkedDeque<>());

        synchronized (timestamps) {
            while (!timestamps.isEmpty() && timestamps.peekFirst().isBefore(cutoff)) {
                timestamps.pollFirst();
            }
            if (timestamps.size() >= maxRequests) {
                Instant oldest = timestamps.peekFirst();
                long retryAfter = oldest == null ? windowSeconds
                    : Math.max(1L, oldest.plusSeconds(windowSeconds).getEpochSecond() - now.getEpochSecond());
                return OptionalLong.of(retryAfter);
            }
            timestamps.addLast(now);
            return OptionalLong.empty();
        }
    }
}
