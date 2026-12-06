package com.oneoff.repository;

import com.oneoff.domain.Delivery;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface DeliveryRepository extends JpaRepository<Delivery, UUID> {

    Optional<Delivery> findByComponentId(UUID componentId);

    Optional<Delivery> findByClaimId(UUID claimId);

    Optional<Delivery> findByLicenseId(UUID licenseId);

    List<Delivery> findAllBySha256(String sha256);

    List<Delivery> findByOwnerIdOrderByCreatedAtDesc(UUID ownerId);

    boolean existsByFilePath(String filePath);
}
