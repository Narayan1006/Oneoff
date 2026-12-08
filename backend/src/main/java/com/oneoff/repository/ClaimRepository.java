package com.oneoff.repository;

import com.oneoff.domain.Claim;
import com.oneoff.domain.ClaimState;
import jakarta.persistence.LockModeType;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface ClaimRepository extends JpaRepository<Claim, UUID> {

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT c FROM Claim c WHERE c.id = :id")
    Optional<Claim> findByIdForUpdate(@Param("id") UUID id);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT c FROM Claim c WHERE c.componentId = :componentId AND c.state = com.oneoff.domain.ClaimState.HELD")
    Optional<Claim> findActiveHoldByComponentIdForUpdate(@Param("componentId") UUID componentId);

    long countByUserIdAndStateAndExpiresAtAfter(UUID userId, ClaimState state, Instant now);

    Optional<Claim> findFirstByUserIdAndStateAndExpiresAtAfterOrderByCreatedAtDesc(
        UUID userId, ClaimState state, Instant now
    );

    @Query("""
        SELECT c FROM Claim c
        WHERE c.userId = :userId
          AND (
            (c.state = com.oneoff.domain.ClaimState.CONFIRMED AND c.createdAt >= :windowStart)
            OR (c.state = com.oneoff.domain.ClaimState.HELD AND c.expiresAt > :now AND c.createdAt >= :windowStart)
          )
        ORDER BY c.createdAt ASC
        """)
    List<Claim> findCountedInRollingWindow(
        @Param("userId") UUID userId,
        @Param("windowStart") Instant windowStart,
        @Param("now") Instant now
    );

    @Query("""
        SELECT c FROM Claim c
        WHERE c.state = com.oneoff.domain.ClaimState.HELD
          AND c.expiresAt <= :now
        ORDER BY c.expiresAt ASC
        """)
    List<Claim> findExpiredHolds(@Param("now") Instant now);

    Optional<Claim> findByComponentIdAndState(UUID componentId, ClaimState state);

    boolean existsByComponentId(UUID componentId);

    List<Claim> findByUserIdOrderByCreatedAtDesc(UUID userId);
}
