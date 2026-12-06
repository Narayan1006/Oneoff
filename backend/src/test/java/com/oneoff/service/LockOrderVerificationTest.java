package com.oneoff.service;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.oneoff.domain.Claim;
import com.oneoff.domain.Component;
import com.oneoff.domain.ComponentCategory;
import com.oneoff.domain.ComponentStatus;
import com.oneoff.domain.Role;
import com.oneoff.domain.User;
import com.oneoff.repository.ClaimRepository;
import com.oneoff.repository.ComponentRepository;
import com.oneoff.repository.IdempotencyKeyRepository;
import com.oneoff.repository.UserRepository;
import jakarta.persistence.EntityManager;
import jakarta.persistence.Query;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.InOrder;
import tools.jackson.databind.ObjectMapper;

class LockOrderVerificationTest {

    private UserRepository userRepository;
    private ComponentRepository componentRepository;
    private ClaimRepository claimRepository;
    private IdempotencyKeyRepository idempotencyKeyRepository;
    private ClaimService claimService;

    private final Instant now = Instant.parse("2026-12-06T10:00:00Z");
    private final UUID userId = UUID.randomUUID();
    private final UUID componentId = UUID.randomUUID();
    private final UUID claimId = UUID.randomUUID();

    @BeforeEach
    void setUp() {
        userRepository = mock(UserRepository.class);
        componentRepository = mock(ComponentRepository.class);
        claimRepository = mock(ClaimRepository.class);
        idempotencyKeyRepository = mock(IdempotencyKeyRepository.class);
        EntityManager em = mock(EntityManager.class);
        when(em.createNativeQuery(any(String.class))).thenReturn(mock(Query.class));

        claimService = new ClaimService(
            userRepository,
            componentRepository,
            claimRepository,
            idempotencyKeyRepository,
            (u, c) -> {},
            em,
            new ObjectMapper(),
            Clock.fixed(now, ZoneOffset.UTC),
            600, 86400, 3000
        );

        User user = new User(userId, "u@example.com", "u_handle", "hash", Role.MEMBER, now);
        when(userRepository.findByIdForUpdate(userId)).thenReturn(Optional.of(user));
    }

    @Test
    void holdLocksUsersThenComponentsThenClaims() {
        Component comp = new Component(
            componentId, "C", "D", new String[]{"ui"}, ComponentCategory.card,
            ComponentStatus.HELD, now.minusSeconds(60), "p.jpg", "o.png", "s.zip", "0".repeat(64), null, now
        );
        Claim expiredHold = new Claim(UUID.randomUUID(), componentId, UUID.randomUUID(), now.minusSeconds(1), now.minusSeconds(600));
        when(componentRepository.findByIdForUpdate(componentId)).thenReturn(Optional.of(comp));
        when(claimRepository.findActiveHoldByComponentIdForUpdate(componentId)).thenReturn(Optional.of(expiredHold));
        when(claimRepository.findCountedInRollingWindow(any(), any(), any())).thenReturn(List.of());

        claimService.hold(userId, componentId);

        InOrder order = inOrder(userRepository, componentRepository, claimRepository);
        order.verify(userRepository).findByIdForUpdate(userId);
        order.verify(componentRepository).findByIdForUpdate(componentId);
        order.verify(claimRepository).findActiveHoldByComponentIdForUpdate(componentId);
    }

    @Test
    void confirmLocksUsersThenComponentsThenClaims() {
        Component comp = new Component(
            componentId, "C", "D", new String[]{"ui"}, ComponentCategory.card,
            ComponentStatus.HELD, now.minusSeconds(60), "p.jpg", "o.png", "s.zip", "0".repeat(64), null, now
        );
        Claim claim = new Claim(claimId, componentId, userId, now.plusSeconds(600), now);
        when(claimRepository.findById(claimId)).thenReturn(Optional.of(claim));
        when(componentRepository.findByIdForUpdate(componentId)).thenReturn(Optional.of(comp));
        when(claimRepository.findByIdForUpdate(claimId)).thenReturn(Optional.of(claim));
        when(idempotencyKeyRepository.findByUserIdAndEndpointAndIdemKey(any(), any(), any())).thenReturn(Optional.empty());

        claimService.confirm(userId, claimId, "idem-key-12345");

        InOrder order = inOrder(userRepository, componentRepository, claimRepository);
        order.verify(userRepository).findByIdForUpdate(userId);
        order.verify(componentRepository).findByIdForUpdate(componentId);
        order.verify(claimRepository).findByIdForUpdate(claimId);
    }

    @Test
    void cancelLocksUsersThenComponentsThenClaims() {
        Component comp = new Component(
            componentId, "C", "D", new String[]{"ui"}, ComponentCategory.card,
            ComponentStatus.HELD, now.minusSeconds(60), "p.jpg", "o.png", "s.zip", "0".repeat(64), null, now
        );
        Claim claim = new Claim(claimId, componentId, userId, now.plusSeconds(600), now);
        when(claimRepository.findById(claimId)).thenReturn(Optional.of(claim));
        when(componentRepository.findByIdForUpdate(componentId)).thenReturn(Optional.of(comp));
        when(claimRepository.findByIdForUpdate(claimId)).thenReturn(Optional.of(claim));

        claimService.cancel(userId, claimId);

        InOrder order = inOrder(userRepository, componentRepository, claimRepository);
        order.verify(userRepository).findByIdForUpdate(userId);
        order.verify(componentRepository).findByIdForUpdate(componentId);
        order.verify(claimRepository).findByIdForUpdate(claimId);
    }

    @Test
    void expireSingleHoldLocksComponentsThenClaims() {
        Component comp = new Component(
            componentId, "C", "D", new String[]{"ui"}, ComponentCategory.card,
            ComponentStatus.HELD, now.minusSeconds(60), "p.jpg", "o.png", "s.zip", "0".repeat(64), null, now
        );
        Claim expiredHold = new Claim(claimId, componentId, userId, now.minusSeconds(1), now.minusSeconds(600));
        when(componentRepository.findByIdForUpdate(componentId)).thenReturn(Optional.of(comp));
        when(claimRepository.findByIdForUpdate(claimId)).thenReturn(Optional.of(expiredHold));

        claimService.expireSingleHold(claimId, componentId);

        InOrder order = inOrder(componentRepository, claimRepository);
        order.verify(componentRepository).findByIdForUpdate(componentId);
        order.verify(claimRepository).findByIdForUpdate(claimId);
    }
}
