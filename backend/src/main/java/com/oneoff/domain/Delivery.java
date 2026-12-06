package com.oneoff.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "deliveries")
public class Delivery {

    @Id
    private UUID id;

    @Column(name = "component_id", nullable = false, unique = true)
    private UUID componentId;

    @Column(name = "claim_id", nullable = false, unique = true)
    private UUID claimId;

    @Column(name = "owner_id", nullable = false)
    private UUID ownerId;

    @Column(name = "license_id", nullable = false, unique = true)
    private UUID licenseId;

    @Column(name = "current_version", nullable = false)
    private int currentVersion;

    @Column(name = "file_path", nullable = false, length = 512)
    private String filePath;

    @Column(name = "sha256", nullable = false, length = 64)
    private String sha256;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    protected Delivery() {}

    public Delivery(
        UUID id,
        UUID componentId,
        UUID claimId,
        UUID ownerId,
        UUID licenseId,
        int currentVersion,
        String filePath,
        String sha256,
        Instant createdAt
    ) {
        this.id = id;
        this.componentId = componentId;
        this.claimId = claimId;
        this.ownerId = ownerId;
        this.licenseId = licenseId;
        this.currentVersion = currentVersion;
        this.filePath = filePath;
        this.sha256 = sha256;
        this.createdAt = createdAt;
    }

    public UUID getId() { return id; }
    public UUID getComponentId() { return componentId; }
    public UUID getClaimId() { return claimId; }
    public UUID getOwnerId() { return ownerId; }
    public UUID getLicenseId() { return licenseId; }
    public int getCurrentVersion() { return currentVersion; }
    public String getFilePath() { return filePath; }
    public String getSha256() { return sha256; }
    public Instant getCreatedAt() { return createdAt; }
}
