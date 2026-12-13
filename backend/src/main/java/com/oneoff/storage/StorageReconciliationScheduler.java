package com.oneoff.storage;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
@ConditionalOnProperty(name = "oneoff.storage.reconcile-enabled", havingValue = "true", matchIfMissing = true)
public class StorageReconciliationScheduler {

    private final StorageReconciliationService reconciliationService;

    public StorageReconciliationScheduler(StorageReconciliationService reconciliationService) {
        this.reconciliationService = reconciliationService;
    }

    @Scheduled(fixedDelayString = "${oneoff.storage.reconcile-interval-ms:3600000}")
    public void runSweep() {
        reconciliationService.reconcile();
    }
}
