package com.oneoff.service;

import java.util.UUID;
import org.springframework.stereotype.Component;

@Component
public class MockPaymentGateway implements PaymentGateway {

    private volatile boolean failNext = false;

    public void setFailNext(boolean failNext) {
        this.failNext = failNext;
    }

    @Override
    public void authorize(UUID userId, UUID claimId) {
        if (failNext) {
            failNext = false;
            throw new IllegalStateException("Mock payment gateway failure.");
        }
    }
}
