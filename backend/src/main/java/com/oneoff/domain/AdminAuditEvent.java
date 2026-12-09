package com.oneoff.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

@Entity
@Table(name = "admin_audit_events")
public class AdminAuditEvent {

    public enum Action {
        UPLOAD,
        EDIT_METADATA,
        REPLACE_FILES,
        SCHEDULE,
        AUTO_ASSIGN,
        DELETE,
        PROMOTE_ADMIN,
        DEMOTE_ADMIN,
        ROTATE_ADMIN_PASSWORD
    }

    @Id
    private UUID id;

    @Column(name = "actor_user_id", nullable = false)
    private UUID actorUserId;

    @Column(name = "actor_username", nullable = false, length = 64)
    private String actorUsername;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 32)
    private Action action;

    @Column(name = "component_id")
    private UUID componentId;

    @Column(name = "component_title", nullable = false, length = 160)
    private String componentTitle;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(nullable = false, columnDefinition = "jsonb")
    private String details;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    protected AdminAuditEvent() {}

    public AdminAuditEvent(
        UUID id,
        UUID actorUserId,
        String actorUsername,
        Action action,
        UUID componentId,
        String componentTitle,
        String details,
        Instant createdAt
    ) {
        this.id = id;
        this.actorUserId = actorUserId;
        this.actorUsername = actorUsername;
        this.action = action;
        this.componentId = componentId;
        this.componentTitle = componentTitle;
        this.details = details == null ? "{}" : details;
        this.createdAt = createdAt;
    }

    public UUID getId() { return id; }
    public UUID getActorUserId() { return actorUserId; }
    public String getActorUsername() { return actorUsername; }
    public Action getAction() { return action; }
    public UUID getComponentId() { return componentId; }
    public String getComponentTitle() { return componentTitle; }
    public String getDetails() { return details; }
    public Instant getCreatedAt() { return createdAt; }
}
