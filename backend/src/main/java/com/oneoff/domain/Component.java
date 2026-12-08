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
@Table(name = "components")
public class Component {

    @Id
    private UUID id;

    @Column(nullable = false, length = 160)
    private String title;

    @Column(nullable = false, columnDefinition = "TEXT")
    private String description;

    @Column(nullable = false, columnDefinition = "text[]")
    private String[] tags;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 32)
    private ComponentCategory category;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 16)
    private ComponentStatus status;

    @Column(name = "drop_at")
    private Instant dropAt;

    @Column(name = "owner_id")
    private UUID ownerId;

    @Column(name = "preview_path", nullable = false, length = 512)
    private String previewPath;

    @Column(name = "original_image_path", nullable = false, length = 512)
    private String originalImagePath;

    @Column(name = "source_zip_path", nullable = false, length = 512)
    private String sourceZipPath;

    @Column(name = "source_sha256", nullable = false, length = 64)
    private String sourceSha256;

    @Column(name = "created_by")
    private UUID createdBy;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    protected Component() {}

    public Component(
        UUID id,
        String title,
        String description,
        String[] tags,
        ComponentCategory category,
        ComponentStatus status,
        Instant dropAt,
        String previewPath,
        String originalImagePath,
        String sourceZipPath,
        String sourceSha256,
        UUID createdBy,
        Instant createdAt
    ) {
        this.id = id;
        this.title = title;
        this.description = description;
        this.tags = tags;
        this.category = category;
        this.status = status;
        this.dropAt = dropAt;
        this.previewPath = previewPath;
        this.originalImagePath = originalImagePath;
        this.sourceZipPath = sourceZipPath;
        this.sourceSha256 = sourceSha256;
        this.createdBy = createdBy;
        this.createdAt = createdAt;
    }

    public ComponentStatus effectiveStatus(Instant now) {
        if (status == ComponentStatus.UPCOMING && dropAt != null && !dropAt.isAfter(now)) {
            return ComponentStatus.AVAILABLE;
        }
        return status;
    }

    public Long countdownSeconds(Instant now) {
        if (effectiveStatus(now) != ComponentStatus.UPCOMING || dropAt == null) {
            return null;
        }
        return Math.max(0L, java.time.Duration.between(now, dropAt).getSeconds());
    }

    public void scheduleDrop(Instant dropAt) {
        this.dropAt = dropAt;
    }

    public void updateMetadata(String title, String description, String[] tags, ComponentCategory category) {
        this.title = title;
        this.description = description;
        this.tags = tags;
        this.category = category;
    }

    public void replaceSourceZip(String sourceZipPath, String sourceSha256) {
        this.sourceZipPath = sourceZipPath;
        this.sourceSha256 = sourceSha256;
    }

    public void replacePreviewImages(String previewPath, String originalImagePath) {
        this.previewPath = previewPath;
        this.originalImagePath = originalImagePath;
    }

    public void markHeld() {
        this.status = ComponentStatus.HELD;
    }

    public void markAvailable() {
        this.status = ComponentStatus.AVAILABLE;
    }

    public void markAcquired(UUID ownerId) {
        this.status = ComponentStatus.ACQUIRED;
        this.ownerId = ownerId;
    }

    public UUID getId() { return id; }
    public String getTitle() { return title; }
    public String getDescription() { return description; }
    public String[] getTags() { return tags; }
    public ComponentCategory getCategory() { return category; }
    public ComponentStatus getStatus() { return status; }
    public Instant getDropAt() { return dropAt; }
    public UUID getOwnerId() { return ownerId; }
    public String getPreviewPath() { return previewPath; }
    public String getOriginalImagePath() { return originalImagePath; }
    public String getSourceZipPath() { return sourceZipPath; }
    public String getSourceSha256() { return sourceSha256; }
    public UUID getCreatedBy() { return createdBy; }
    public Instant getCreatedAt() { return createdAt; }
}
