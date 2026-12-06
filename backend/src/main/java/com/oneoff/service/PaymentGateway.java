package com.oneoff.service;

import java.util.UUID;

public interface PaymentGateway {
    void authorize(UUID userId, UUID claimId);
}
