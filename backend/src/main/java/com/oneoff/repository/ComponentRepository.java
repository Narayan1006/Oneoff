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
          AND (
            :status IS NULL
            OR (:status = com.oneoff.domain.ComponentStatus.UPCOMING AND c.status = com.oneoff.domain.ComponentStatus.UPCOMING AND (c.dropAt IS NULL OR c.dropAt > :now))
            OR (:status = com.oneoff.domain.ComponentStatus.AVAILABLE AND (c.status = com.oneoff.domain.ComponentStatus.AVAILABLE OR (c.status = com.oneoff.domain.ComponentStatus.UPCOMING AND c.dropAt IS NOT NULL AND c.dropAt <= :now)))
            OR (:status NOT IN (com.oneoff.domain.ComponentStatus.UPCOMING, com.oneoff.domain.ComponentStatus.AVAILABLE) AND c.status = :status)
          )
        ORDER BY c.createdAt DESC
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
