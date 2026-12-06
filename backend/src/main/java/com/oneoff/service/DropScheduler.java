package com.oneoff.service;

import com.oneoff.repository.ComponentRepository;
import java.time.Clock;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * In-process drop scheduler. Single-instance only; replace with ShedLock or a
 * PostgreSQL advisory lock in multi-instance production deployments.
 */
@Service
public class DropScheduler {

    private static final Logger log = LoggerFactory.getLogger(DropScheduler.class);

    private final ComponentRepository componentRepository;
    private final Clock clock;

    public DropScheduler(ComponentRepository componentRepository, Clock clock) {
        this.componentRepository = componentRepository;
        this.clock = clock;
    }

    @Scheduled(fixedDelayString = "${oneoff.drops.scheduler-interval-ms:30000}")
    @Transactional
    public int flipDueDrops() {
        int flipped = componentRepository.flipDueUpcomingToAvailable(clock.instant());
        if (flipped > 0) {
            log.info("Flipped {} due UPCOMING component(s) to AVAILABLE", flipped);
        }
        return flipped;
    }
}
