package com.oneoff.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "downloads")
public class Download {

    @Id
    private UUID id;

    @Column(name = "user_id", nullable = false)
    private UUID userId;

    @Column(name = "delivery_id", nullable = false)
    private UUID deliveryId;

    @Column(name = "version", nullable = false)
    private int version;

    @Column(name = "ip_address", nullable = false, length = 64)
    private String ipAddress;

    @Column(name = "user_agent", length = 256)
    private String userAgent;

    @Column(name = "downloaded_at", nullable = false)
    private Instant downloadedAt;

    protected Download() {}

    public Download(
        UUID id,
        UUID userId,
        UUID deliveryId,
        int version,
        String ipAddress,
        String userAgent,
        Instant downloadedAt
    ) {
        this.id = id;
        this.userId = userId;
        this.deliveryId = deliveryId;
        this.version = version;
        this.ipAddress = ipAddress;
        this.userAgent = userAgent;
        this.downloadedAt = downloadedAt;
    }

    public UUID getId() { return id; }
    public UUID getUserId() { return userId; }
    public UUID getDeliveryId() { return deliveryId; }
    public int getVersion() { return version; }
    public String getIpAddress() { return ipAddress; }
    public String getUserAgent() { return userAgent; }
    public Instant getDownloadedAt() { return downloadedAt; }
}
