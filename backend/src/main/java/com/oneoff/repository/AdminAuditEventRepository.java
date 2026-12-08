package com.oneoff.repository;

import com.oneoff.domain.AdminAuditEvent;
import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface AdminAuditEventRepository extends JpaRepository<AdminAuditEvent, UUID> {
    List<AdminAuditEvent> findByComponentIdOrderByCreatedAtDesc(UUID componentId);
    List<AdminAuditEvent> findAllByOrderByCreatedAtDesc();
}
