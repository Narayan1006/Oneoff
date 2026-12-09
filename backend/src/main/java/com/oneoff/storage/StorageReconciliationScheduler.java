package com.oneoff.storage;

import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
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
