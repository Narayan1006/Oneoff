package com.oneoff.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.oneoff.domain.Claim;
import com.oneoff.repository.ClaimRepository;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class ClaimExpirySchedulerTest {

    @Test
    void oneComponentFailureDoesNotAbortOrRollBackRemainingExpiredHolds() {
        Clock clock = Clock.fixed(Instant.parse("2026-12-06T10:15:00Z"), ZoneOffset.UTC);
        ClaimRepository repo = mock(ClaimRepository.class);
        ClaimService claimService = mock(ClaimService.class);

        Claim c1 = new Claim(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(), Instant.parse("2026-12-06T10:10:00Z"), Instant.parse("2026-12-06T10:00:00Z"));
        Claim c2 = new Claim(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(), Instant.parse("2026-12-06T10:10:00Z"), Instant.parse("2026-12-06T10:00:00Z"));

        when(repo.findExpiredHolds(clock.instant())).thenReturn(List.of(c1, c2));
        when(claimService.expireSingleHold(c1.getId(), c1.getComponentId())).thenThrow(new RuntimeException("Simulated DB error on c1"));
        when(claimService.expireSingleHold(c2.getId(), c2.getComponentId())).thenReturn(true);

        ClaimExpiryScheduler scheduler = new ClaimExpiryScheduler(repo, claimService, clock);
        int released = scheduler.expireOverdueHolds();

        assertThat(released).isEqualTo(1);
    }
}
