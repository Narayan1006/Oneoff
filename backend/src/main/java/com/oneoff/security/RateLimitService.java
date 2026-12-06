package com.oneoff.security;

import java.time.Clock;
import java.time.Instant;
import java.util.Deque;
import java.util.Iterator;
import java.util.Map;
import java.util.OptionalLong;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentLinkedDeque;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

/**
 * Bounded in-memory sliding-window rate limiter.
 * Single-instance only; replace with Redis-backed buckets in multi-instance production.
 */
@Service
public class RateLimitService {

    private record Bucket(Deque<Instant> timestamps, long windowSeconds) {}

    private final ConcurrentHashMap<String, Bucket> buckets = new ConcurrentHashMap<>();
    private final Clock clock;
    private final int maxKeys;

    @Autowired
    public RateLimitService(
        Clock clock,
        @Value("${oneoff.rate-limit.max-keys:10000}") int maxKeys
    ) {
        this.clock = clock;
        this.maxKeys = maxKeys;
    }

    public RateLimitService(Clock clock) {
        this(clock, 10_000);
    }

    public OptionalLong tryConsume(String key, int maxRequests, long windowSeconds) {
        Instant now = clock.instant();
        if (buckets.size() >= maxKeys && !buckets.containsKey(key)) {
            evictExpired(now);
            if (buckets.size() >= maxKeys) {
                evictOneOldest();
            }
        }

        Instant cutoff = now.minusSeconds(windowSeconds);
        Bucket bucket = buckets.computeIfAbsent(key, k -> new Bucket(new ConcurrentLinkedDeque<>(), windowSeconds));

        synchronized (bucket.timestamps()) {
            while (!bucket.timestamps().isEmpty() && bucket.timestamps().peekFirst().isBefore(cutoff)) {
                bucket.timestamps().pollFirst();
            }
            if (bucket.timestamps().size() >= maxRequests) {
                Instant oldest = bucket.timestamps().peekFirst();
                long retryAfter = oldest == null ? windowSeconds
                    : Math.max(1L, oldest.plusSeconds(windowSeconds).getEpochSecond() - now.getEpochSecond());
                return OptionalLong.of(retryAfter);
            }
            bucket.timestamps().addLast(now);
            return OptionalLong.empty();
        }
    }

    void evictExpired(Instant now) {
        Iterator<Map.Entry<String, Bucket>> it = buckets.entrySet().iterator();
        while (it.hasNext()) {
            Map.Entry<String, Bucket> entry = it.next();
            Bucket b = entry.getValue();
            Instant cutoff = now.minusSeconds(b.windowSeconds());
            synchronized (b.timestamps()) {
                while (!b.timestamps().isEmpty() && b.timestamps().peekFirst().isBefore(cutoff)) {
                    b.timestamps().pollFirst();
                }
                if (b.timestamps().isEmpty()) {
                    it.remove();
                }
            }
        }
    }

    private void evictOneOldest() {
        Iterator<String> it = buckets.keySet().iterator();
        if (it.hasNext()) {
            buckets.remove(it.next());
        }
    }

    int bucketCount() {
        return buckets.size();
    }
}
