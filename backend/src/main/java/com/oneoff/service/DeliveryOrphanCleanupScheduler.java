package com.oneoff.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
public class DeliveryOrphanCleanupScheduler {

    private static final Logger log = LoggerFactory.getLogger(DeliveryOrphanCleanupScheduler.class);

    private final DeliveryService deliveryService;
    private final long gracePeriodSeconds;

    public DeliveryOrphanCleanupScheduler(
        DeliveryService deliveryService,
        @Value("${oneoff.delivery.orphan-cleanup-age-seconds:3600}") long gracePeriodSeconds
    ) {
        this.deliveryService = deliveryService;
        this.gracePeriodSeconds = gracePeriodSeconds;
    }

    @Scheduled(fixedDelayString = "${oneoff.delivery.orphan-cleanup-interval-ms:3600000}")
    public void cleanupOrphans() {
        int removed = deliveryService.cleanupOrphanDeliveryFiles(gracePeriodSeconds);
        if (removed > 0) {
            log.info("Removed {} orphan delivery file(s) from privateRoot", removed);
        }
    }
}
