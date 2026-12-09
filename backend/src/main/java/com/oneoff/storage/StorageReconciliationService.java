package com.oneoff.storage;

import com.oneoff.domain.Component;
import com.oneoff.repository.ComponentRepository;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.HashSet;
import java.util.Set;
import java.util.stream.Stream;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

/**
 * Conservative reconciliation sweep for private and public preview storage roots.
 * Never deletes referenced files, delivery archives under {@code deliveries/},
 * or files newer than the configured grace period.
 */
@Service
public class StorageReconciliationService {

    private static final Logger log = LoggerFactory.getLogger(StorageReconciliationService.class);

    private final ComponentRepository componentRepository;
    private final StorageService storageService;
    private final Clock clock;
    private final Duration gracePeriod;

    public StorageReconciliationService(
        ComponentRepository componentRepository,
        StorageService storageService,
        Clock clock,
        @Value("${oneoff.storage.reconcile-grace-minutes:60}") long graceMinutes
    ) {
        this.componentRepository = componentRepository;
        this.storageService = storageService;
        this.clock = clock;
        this.gracePeriod = Duration.ofMinutes(Math.max(1, graceMinutes));
    }

    public int reconcile() {
        Instant cutoff = clock.instant().minus(gracePeriod);
        Set<String> referencedPrivate = new HashSet<>();
        Set<String> referencedPublic = new HashSet<>();

        for (Component c : componentRepository.findAll()) {
            if (c.getSourceZipPath() != null) referencedPrivate.add(c.getSourceZipPath());
            if (c.getOriginalImagePath() != null) referencedPrivate.add(c.getOriginalImagePath());
            if (c.getPreviewPath() != null) referencedPublic.add(c.getPreviewPath());
        }

        int removed = 0;
        removed += sweepRoot(storageService.getPrivateRoot(), referencedPrivate, cutoff, true);
        removed += sweepRoot(storageService.getPublicPreviewRoot(), referencedPublic, cutoff, false);
        if (removed > 0) {
            log.info("Storage reconciliation removed {} stale unreferenced file(s)", removed);
        }
        return removed;
    }

    private int sweepRoot(Path root, Set<String> referenced, Instant cutoff, boolean skipDeliveriesDir) {
        if (!Files.isDirectory(root)) {
            return 0;
        }
        int removed = 0;
        try (Stream<Path> entries = Files.list(root)) {
            for (Path entry : entries.toList()) {
                if (Files.isDirectory(entry)) {
                    // Never touch deliveries/ or any nested directories
                    if (skipDeliveriesDir && entry.normalize().equals(storageService.getPrivateDeliveriesRoot())) {
                        continue;
                    }
                    continue;
                }
                if (!Files.isRegularFile(entry)) {
                    continue;
                }
                String name = entry.getFileName().toString();
                if (referenced.contains(name)) {
                    continue;
                }
                Instant lastModified = Files.getLastModifiedTime(entry).toInstant();
                if (!lastModified.isBefore(cutoff)) {
                    continue;
                }
                if (Files.deleteIfExists(entry)) {
                    removed++;
                }
            }
        } catch (IOException ex) {
            log.warn("Storage reconciliation failed while scanning {}: {}", root, ex.getMessage());
        }
        return removed;
    }
}
