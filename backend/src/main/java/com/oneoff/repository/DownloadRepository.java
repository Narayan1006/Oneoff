package com.oneoff.repository;

import com.oneoff.domain.Download;
import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface DownloadRepository extends JpaRepository<Download, UUID> {

    long countByDeliveryId(UUID deliveryId);

    List<Download> findByDeliveryIdOrderByDownloadedAtDesc(UUID deliveryId);
}
