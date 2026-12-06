package com.oneoff.service;

import com.oneoff.domain.Claim;
import com.oneoff.domain.ClaimState;
import com.oneoff.domain.Component;
import com.oneoff.domain.ComponentStatus;
import com.oneoff.domain.IdempotencyKey;
import com.oneoff.repository.ClaimRepository;
import com.oneoff.repository.ComponentRepository;
import com.oneoff.repository.IdempotencyKeyRepository;
import com.oneoff.repository.UserRepository;
import com.oneoff.service.ComponentService.ResourceNotFoundException;
import jakarta.persistence.EntityManager;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.HexFormat;
import java.util.List;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.ObjectMapper;

@Service
public class ClaimService {

    public static class ClaimConflictException extends RuntimeException {
        private final String code;
        public ClaimConflictException(String code, String message) {
            super(message);
            this.code = code;
        }
        public String getCode() { return code; }
    }

    public static class QuotaExceededException extends ClaimConflictException {
        private final Instant nextSlotOpensAt;
        public QuotaExceededException(String message, Instant nextSlotOpensAt) {
            super("QUOTA_EXCEEDED", message);
            this.nextSlotOpensAt = nextSlotOpensAt;
        }
        public Instant getNextSlotOpensAt() { return nextSlotOpensAt; }
    }

    public static class HoldExpiredException extends ClaimConflictException {
        public HoldExpiredException(String message) {
            super("HOLD_EXPIRED", message);
        }
    }

    public static class IdempotencyReuseException extends RuntimeException {
        public IdempotencyReuseException(String message) { super(message); }
    }

    public record ClaimResponse(
        UUID id,
        UUID componentId,
        String state,
        Instant expiresAt,
        Instant createdAt,
        Instant confirmedAt,
        Instant cancelledAt
    ) {
        public static ClaimResponse from(Claim c) {
            return new ClaimResponse(
                c.getId(), c.getComponentId(), c.getState().name(),
                c.getExpiresAt(), c.getCreatedAt(), c.getConfirmedAt(), c.getCancelledAt()
            );
        }
    }

    public record ConfirmResult(ClaimResponse response, boolean replayed) {}

    public record QuotaResponse(
        int used,
        int limit,
        Instant nextSlotOpensAt,
        ClaimResponse activeHold
    ) {}

    private static final String CONFIRM_ENDPOINT = "POST:/api/claims/confirm";
    private static final int WEEKLY_LIMIT = 3;

    private final UserRepository userRepository;
    private final ComponentRepository componentRepository;
    private final ClaimRepository claimRepository;
    private final IdempotencyKeyRepository idempotencyKeyRepository;
    private final PaymentGateway paymentGateway;
    private final EntityManager entityManager;
    private final ObjectMapper objectMapper;
    private final Clock clock;
    private final long holdTtlSeconds;
    private final long idempotencyTtlSeconds;
    private final long lockTimeoutMs;

    public ClaimService(
        UserRepository userRepository,
        ComponentRepository componentRepository,
        ClaimRepository claimRepository,
        IdempotencyKeyRepository idempotencyKeyRepository,
        PaymentGateway paymentGateway,
        EntityManager entityManager,
        ObjectMapper objectMapper,
        Clock clock,
        @Value("${oneoff.claims.hold-ttl-seconds:600}") long holdTtlSeconds,
        @Value("${oneoff.claims.idempotency-ttl-seconds:86400}") long idempotencyTtlSeconds,
        @Value("${oneoff.db.lock-timeout-ms:3000}") long lockTimeoutMs
    ) {
        this.userRepository = userRepository;
        this.componentRepository = componentRepository;
        this.claimRepository = claimRepository;
        this.idempotencyKeyRepository = idempotencyKeyRepository;
        this.paymentGateway = paymentGateway;
        this.entityManager = entityManager;
        this.objectMapper = objectMapper;
        this.clock = clock;
        this.holdTtlSeconds = holdTtlSeconds;
        this.idempotencyTtlSeconds = idempotencyTtlSeconds;
        this.lockTimeoutMs = lockTimeoutMs;
    }

    @Transactional
    public ClaimResponse hold(UUID userId, UUID componentId) {
        setLocalLockTimeout();
        Instant now = clock.instant();

        // Lock order: users -> components -> claims
        userRepository.findByIdForUpdate(userId)
            .orElseThrow(() -> new ResourceNotFoundException("User not found."));
        Component component = componentRepository.findByIdForUpdate(componentId)
            .orElseThrow(() -> new ResourceNotFoundException("Component not found."));

        ComponentStatus eff = component.effectiveStatus(now);
        if (eff == ComponentStatus.UPCOMING) {
            throw new ClaimConflictException("NOT_DROPPED_YET", "Component has not dropped yet.");
        }
        if (component.getStatus() == ComponentStatus.UPCOMING && eff == ComponentStatus.AVAILABLE) {
            component.markAvailable();
        }

        if (component.getStatus() == ComponentStatus.HELD) {
            Claim existingHold = claimRepository.findActiveHoldByComponentIdForUpdate(componentId).orElse(null);
            if (existingHold != null && existingHold.isExpiredAt(now)) {
                existingHold.markExpired(now);
                claimRepository.saveAndFlush(existingHold);
                component.markAvailable();
                componentRepository.saveAndFlush(component);
            }
        }

        if (component.getStatus() != ComponentStatus.AVAILABLE) {
            throw new ClaimConflictException("COMPONENT_UNAVAILABLE", "Component is not available.");
        }

        if (claimRepository.countByUserIdAndStateAndExpiresAtAfter(userId, ClaimState.HELD, now) >= 1) {
            throw new ClaimConflictException("ACTIVE_HOLD_EXISTS", "You already have an active hold.");
        }

        Instant windowStart = now.minus(7, ChronoUnit.DAYS);
        List<Claim> counted = claimRepository.findCountedInRollingWindow(userId, windowStart, now);
        if (counted.size() >= WEEKLY_LIMIT) {
            Instant nextSlot = counted.get(0).getCreatedAt().plus(7, ChronoUnit.DAYS);
            throw new QuotaExceededException("Weekly claim quota exceeded.", nextSlot);
        }

        try {
            Claim claim = new Claim(UUID.randomUUID(), componentId, userId, now.plusSeconds(holdTtlSeconds), now);
            claimRepository.saveAndFlush(claim);
            component.markHeld();
            componentRepository.saveAndFlush(component);
            return ClaimResponse.from(claim);
        } catch (DataIntegrityViolationException ex) {
            throw new ClaimConflictException("COMPONENT_UNAVAILABLE", "Component is not available.");
        }
    }

    @Transactional(noRollbackFor = HoldExpiredException.class)
    public ConfirmResult confirm(UUID userId, UUID claimId, String idemKey) {
        setLocalLockTimeout();
        Instant now = clock.instant();

        // Lock users row first to serialize idempotency + quota/confirm for this user
        userRepository.findByIdForUpdate(userId)
            .orElseThrow(() -> new ResourceNotFoundException("User not found."));

        String requestHash = sha256Hex(claimId.toString());
        IdempotencyKey existingKey = idempotencyKeyRepository
            .findByUserIdAndEndpointAndIdemKey(userId, CONFIRM_ENDPOINT, idemKey)
            .orElse(null);
        if (existingKey != null && existingKey.getExpiresAt().isAfter(now)) {
            if (!existingKey.getRequestHash().equals(requestHash)) {
                throw new IdempotencyReuseException("Idempotency-Key reused with a different request.");
            }
            ClaimResponse cached = objectMapper.readValue(existingKey.getResponseBody(), ClaimResponse.class);
            return new ConfirmResult(cached, true);
        }

        Claim lookup = claimRepository.findById(claimId)
            .orElseThrow(() -> new ResourceNotFoundException("Claim not found."));
        if (!lookup.getUserId().equals(userId)) {
            throw new ResourceNotFoundException("Claim not found.");
        }

        // Lock order: users (already locked) -> components -> claims
        Component component = componentRepository.findByIdForUpdate(lookup.getComponentId())
            .orElseThrow(() -> new ResourceNotFoundException("Component not found."));
        Claim claim = claimRepository.findByIdForUpdate(claimId)
            .orElseThrow(() -> new ResourceNotFoundException("Claim not found."));

        if (claim.getState() != ClaimState.HELD) {
            throw new ClaimConflictException("INVALID_TRANSITION", "Claim cannot be confirmed in its current state.");
        }
        if (claim.isExpiredAt(now)) {
            claim.markExpired(now);
            claimRepository.saveAndFlush(claim);
            component.markAvailable();
            componentRepository.saveAndFlush(component);
            throw new HoldExpiredException("Hold has expired.");
        }

        paymentGateway.authorize(userId, claimId);

        claim.markConfirmed(now);
        claimRepository.saveAndFlush(claim);
        component.markAcquired(userId);
        componentRepository.saveAndFlush(component);

        ClaimResponse response = ClaimResponse.from(claim);
        String jsonBody = objectMapper.writeValueAsString(response);
        IdempotencyKey savedKey = new IdempotencyKey(
            UUID.randomUUID(),
            userId,
            CONFIRM_ENDPOINT,
            idemKey,
            requestHash,
            200,
            jsonBody,
            now.plusSeconds(idempotencyTtlSeconds),
            now
        );
        idempotencyKeyRepository.saveAndFlush(savedKey);
        return new ConfirmResult(response, false);
    }

    @Transactional
    public ClaimResponse cancel(UUID userId, UUID claimId) {
        setLocalLockTimeout();
        Instant now = clock.instant();

        userRepository.findByIdForUpdate(userId)
            .orElseThrow(() -> new ResourceNotFoundException("User not found."));

        Claim lookup = claimRepository.findById(claimId)
            .orElseThrow(() -> new ResourceNotFoundException("Claim not found."));
        if (!lookup.getUserId().equals(userId)) {
            throw new ResourceNotFoundException("Claim not found.");
        }

        // Lock order: users -> components -> claims
        Component component = componentRepository.findByIdForUpdate(lookup.getComponentId())
            .orElseThrow(() -> new ResourceNotFoundException("Component not found."));
        Claim claim = claimRepository.findByIdForUpdate(claimId)
            .orElseThrow(() -> new ResourceNotFoundException("Claim not found."));

        if (claim.getState() != ClaimState.HELD) {
            throw new ClaimConflictException("INVALID_TRANSITION", "Only HELD claims can be cancelled.");
        }

        claim.markCancelled(now);
        claimRepository.saveAndFlush(claim);
        component.markAvailable();
        componentRepository.saveAndFlush(component);
        return ClaimResponse.from(claim);
    }

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public boolean expireSingleHold(UUID claimId, UUID componentId) {
        setLocalLockTimeout();
        Instant now = clock.instant();

        // Lock order for expiry job: components -> claims (never bulk UPDATE)
        Component component = componentRepository.findByIdForUpdate(componentId).orElse(null);
        Claim claim = claimRepository.findByIdForUpdate(claimId).orElse(null);
        if (component == null || claim == null) {
            return false;
        }
        if (claim.getState() != ClaimState.HELD || !claim.isExpiredAt(now)) {
            return false;
        }
        claim.markExpired(now);
        claimRepository.saveAndFlush(claim);
        if (component.getStatus() == ComponentStatus.HELD) {
            component.markAvailable();
            componentRepository.saveAndFlush(component);
        }
        return true;
    }

    @Transactional
    public int cleanupExpiredIdempotencyKeys() {
        return idempotencyKeyRepository.deleteExpired(clock.instant());
    }

    @Transactional(readOnly = true)
    public List<ClaimResponse> getMyClaims(UUID userId) {
        return claimRepository.findByUserIdOrderByCreatedAtDesc(userId).stream()
            .map(ClaimResponse::from)
            .toList();
    }

    @Transactional(readOnly = true)
    public QuotaResponse getMyQuota(UUID userId) {
        Instant now = clock.instant();
        Instant windowStart = now.minus(7, ChronoUnit.DAYS);
        List<Claim> counted = claimRepository.findCountedInRollingWindow(userId, windowStart, now);
        Instant nextSlot = counted.size() >= WEEKLY_LIMIT
            ? counted.get(0).getCreatedAt().plus(7, ChronoUnit.DAYS)
            : null;
        ClaimResponse activeHold = claimRepository
            .findFirstByUserIdAndStateAndExpiresAtAfterOrderByCreatedAtDesc(userId, ClaimState.HELD, now)
            .map(ClaimResponse::from)
            .orElse(null);
        return new QuotaResponse(counted.size(), WEEKLY_LIMIT, nextSlot, activeHold);
    }

    private void setLocalLockTimeout() {
        entityManager.createNativeQuery("SET LOCAL lock_timeout = '" + lockTimeoutMs + "ms'").executeUpdate();
    }

    private static String sha256Hex(String input) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            return HexFormat.of().formatHex(md.digest(input.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 unavailable", e);
        }
    }
}
