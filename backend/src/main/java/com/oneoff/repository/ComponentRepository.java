package com.oneoff.repository;

import com.oneoff.domain.Component;
import com.oneoff.domain.ComponentCategory;
import com.oneoff.domain.ComponentStatus;
import jakarta.persistence.LockModeType;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface ComponentRepository extends JpaRepository<Component, UUID> {

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT c FROM Component c WHERE c.id = :id")
    Optional<Component> findByIdForUpdate(@Param("id") UUID id);

    @Query("""
        SELECT c FROM Component c
        WHERE (:category IS NULL OR c.category = :category)
          AND (c.status = com.oneoff.domain.ComponentStatus.AVAILABLE
               OR (c.status = com.oneoff.domain.ComponentStatus.UPCOMING AND c.dropAt IS NOT NULL AND c.dropAt <= :now))
        ORDER BY COALESCE(c.dropAt, c.createdAt) DESC, c.createdAt DESC, c.id DESC
        """)
    Page<Component> findAvailableOrdered(
        @Param("category") ComponentCategory category,
        @Param("now") Instant now,
        Pageable pageable
    );

    @Query("""
        SELECT c FROM Component c
        WHERE (:category IS NULL OR c.category = :category)
          AND c.status = com.oneoff.domain.ComponentStatus.UPCOMING
          AND (c.dropAt IS NULL OR c.dropAt > :now)
        ORDER BY c.dropAt ASC NULLS LAST, c.id ASC
        """)
    Page<Component> findUpcomingOrdered(
        @Param("category") ComponentCategory category,
        @Param("now") Instant now,
        Pageable pageable
    );

    @Query("""
        SELECT c FROM Component c
        WHERE (:category IS NULL OR c.category = :category)
          AND c.status = com.oneoff.domain.ComponentStatus.ACQUIRED
        ORDER BY COALESCE(
          (SELECT MAX(cl.confirmedAt) FROM Claim cl WHERE cl.componentId = c.id AND cl.state = com.oneoff.domain.ClaimState.CONFIRMED),
          c.dropAt,
          c.createdAt
        ) DESC, c.id DESC
        """)
    Page<Component> findAcquiredOrdered(
        @Param("category") ComponentCategory category,
        Pageable pageable
    );

    @Query("""
        SELECT c FROM Component c
        WHERE (:category IS NULL OR c.category = :category)
          AND (:status IS NULL OR c.status = :status)
        ORDER BY
          CASE
            WHEN (c.status = com.oneoff.domain.ComponentStatus.AVAILABLE
                  OR (c.status = com.oneoff.domain.ComponentStatus.UPCOMING AND c.dropAt IS NOT NULL AND c.dropAt <= :now)) THEN 0
            WHEN (c.status = com.oneoff.domain.ComponentStatus.UPCOMING AND (c.dropAt IS NULL OR c.dropAt > :now)) THEN 1
            WHEN c.status = com.oneoff.domain.ComponentStatus.HELD THEN 2
            ELSE 3
          END ASC,
          COALESCE(c.dropAt, c.createdAt) DESC,
          c.createdAt DESC,
          c.id DESC
        """)
    Page<Component> findPublicFiltered(
        @Param("status") ComponentStatus status,
        @Param("category") ComponentCategory category,
        @Param("now") Instant now,
        Pageable pageable
    );

    @Query("""
        SELECT c FROM Component c
        WHERE c.status = com.oneoff.domain.ComponentStatus.UPCOMING
          AND (c.dropAt IS NULL OR c.dropAt > :now)
        ORDER BY c.dropAt ASC NULLS LAST, c.createdAt ASC
        """)
    List<Component> findUpcomingSchedule(@Param("now") Instant now);

    @Query("""
        SELECT c FROM Component c
        WHERE c.status = com.oneoff.domain.ComponentStatus.UPCOMING
          AND c.dropAt IS NULL
        ORDER BY c.createdAt ASC
        """)
    List<Component> findUnscheduledUpcoming();

    List<Component> findByOwnerIdOrderByCreatedAtDesc(UUID ownerId);

    boolean existsBySourceZipPath(String sourceZipPath);

    long countByDropAt(Instant dropAt);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("""
        UPDATE Component c
        SET c.status = com.oneoff.domain.ComponentStatus.AVAILABLE
        WHERE c.status = com.oneoff.domain.ComponentStatus.UPCOMING
          AND c.dropAt IS NOT NULL
          AND c.dropAt <= :now
        """)
    int flipDueUpcomingToAvailable(@Param("now") Instant now);
}
