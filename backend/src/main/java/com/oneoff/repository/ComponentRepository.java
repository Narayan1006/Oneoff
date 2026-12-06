package com.oneoff.repository;

import com.oneoff.domain.Component;
import java.util.UUID;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ComponentRepository extends JpaRepository<Component, UUID> {
    Page<Component> findAllByOrderByCreatedAtDesc(Pageable pageable);
}
