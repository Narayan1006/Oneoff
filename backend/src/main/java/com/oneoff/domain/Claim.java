package com.oneoff.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "claims")
public class Claim {

    @Id
    private UUID id;

    @Column(name = "component_id", nullable = false)
    private UUID componentId;

    @Column(name = "user_id", nullable = false)
    private UUID userId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 16)
    private ClaimState state;

    @Column(name = "expires_at", nullable = false)
    private Instant expiresAt;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    @Column(name = "confirmed_at")
    private Instant confirmedAt;

    @Column(name = "cancelled_at")
    private Instant cancelledAt;

    protected Claim() {}

    public Claim(UUID id, UUID componentId, UUID userId, Instant expiresAt, Instant now) {
        this.id = id;
        this.componentId = componentId;
        this.userId = userId;
        this.state = ClaimState.HELD;
        this.expiresAt = expiresAt;
        this.createdAt = now;
        this.updatedAt = now;
    }

    public boolean isExpiredAt(Instant now) {
        return state == ClaimState.HELD && !expiresAt.isAfter(now);
    }

    public void markConfirmed(Instant now) {
        this.state = ClaimState.CONFIRMED;
        this.confirmedAt = now;
        this.updatedAt = now;
    }

    public void markCancelled(Instant now) {
        this.state = ClaimState.CANCELLED;
        this.cancelledAt = now;
        this.updatedAt = now;
    }

    public void markExpired(Instant now) {
        this.state = ClaimState.EXPIRED;
        this.updatedAt = now;
    }

    public UUID getId() { return id; }
    public UUID getComponentId() { return componentId; }
    public UUID getUserId() { return userId; }
    public ClaimState getState() { return state; }
    public Instant getExpiresAt() { return expiresAt; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }
    public Instant getConfirmedAt() { return confirmedAt; }
    public Instant getCancelledAt() { return cancelledAt; }
}
