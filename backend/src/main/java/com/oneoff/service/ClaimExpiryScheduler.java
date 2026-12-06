package com.oneoff.service;

import com.oneoff.domain.Claim;
import com.oneoff.repository.ClaimRepository;
import java.time.Clock;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

/**
 * Processes expired HELD claims one component at a time in separate REQUIRES_NEW
 * transactions via ClaimService so lock order (components -> claims) is preserved.
 */
@Service
public class ClaimExpiryScheduler {

    private static final Logger log = LoggerFactory.getLogger(ClaimExpiryScheduler.class);

    private final ClaimRepository claimRepository;
    private final ClaimService claimService;
    private final Clock clock;

    public ClaimExpiryScheduler(ClaimRepository claimRepository, ClaimService claimService, Clock clock) {
        this.claimRepository = claimRepository;
        this.claimService = claimService;
        this.clock = clock;
    }

    @Scheduled(fixedDelayString = "${oneoff.claims.expiry-interval-ms:60000}")
    public int expireOverdueHolds() {
        List<Claim> overdue = claimRepository.findExpiredHolds(clock.instant());
        int released = 0;
        for (Claim candidate : overdue) {
            try {
                if (claimService.expireSingleHold(candidate.getId(), candidate.getComponentId())) {
                    released++;
                }
            } catch (RuntimeException ex) {
                log.warn("Failed to expire claimId={}: {}", candidate.getId(), ex.getMessage());
            }
        }
        if (released > 0) {
            log.info("Expired {} overdue HELD claim(s)", released);
        }
        return released;
    }

    @Scheduled(fixedDelayString = "${oneoff.claims.idempotency-cleanup-ms:3600000}")
    public int cleanupIdempotencyKeys() {
        return claimService.cleanupExpiredIdempotencyKeys();
    }
}
