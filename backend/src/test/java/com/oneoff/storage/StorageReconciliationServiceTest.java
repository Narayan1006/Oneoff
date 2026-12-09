package com.oneoff.storage;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.oneoff.domain.Component;
import com.oneoff.domain.ComponentCategory;
import com.oneoff.domain.ComponentStatus;
import com.oneoff.repository.ComponentRepository;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.FileTime;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class StorageReconciliationServiceTest {

    @TempDir
    Path tempDir;

    @Test
    void sweepKeepsReferencedFreshAndDeliveryFilesAndDeletesOldOrphans() throws Exception {
        Path priv = tempDir.resolve("private");
        Path pub = tempDir.resolve("public-previews");
        StorageService storageService = new StorageService(priv.toString(), pub.toString());
        ComponentRepository componentRepository = mock(ComponentRepository.class);

        Instant now = Instant.parse("2026-12-09T12:00:00Z");
        Clock clock = Clock.fixed(now, ZoneOffset.UTC);

        String refZip = "ref-source.zip";
        String refOrig = "ref-orig.png";
        String refPrev = "ref-preview.jpg";

        Component referenced = new Component(
            UUID.randomUUID(),
            "Ref",
            "Desc",
            new String[] { "ui" },
            ComponentCategory.card,
            ComponentStatus.UPCOMING,
            now.plusSeconds(3600),
            refPrev,
            refOrig,
            refZip,
            "sha256",
            null,
            now
        );
        when(componentRepository.findAll()).thenReturn(List.of(referenced));

        // 1. Referenced files (even if old) must be kept
        Path refZipPath = priv.resolve(refZip);
        Path refOrigPath = priv.resolve(refOrig);
        Path refPrevPath = pub.resolve(refPrev);
        Files.writeString(refZipPath, "zip");
        Files.writeString(refOrigPath, "orig");
        Files.writeString(refPrevPath, "prev");
        FileTime veryOld = FileTime.from(now.minus(5, ChronoUnit.DAYS));
        Files.setLastModifiedTime(refZipPath, veryOld);
        Files.setLastModifiedTime(refOrigPath, veryOld);
        Files.setLastModifiedTime(refPrevPath, veryOld);

        // 2. Delivery files (even if old) must NEVER be touched
        Path oldDelivery = storageService.getPrivateDeliveriesRoot().resolve("delivery-old.zip");
        Files.writeString(oldDelivery, "delivery");
        Files.setLastModifiedTime(oldDelivery, veryOld);

        // 3. Fresh unreferenced files (within 60-minute grace period) must be kept
        Path freshPriv = priv.resolve("fresh-orphan.zip");
        Path freshPub = pub.resolve("fresh-orphan.jpg");
        Files.writeString(freshPriv, "fresh-zip");
        Files.writeString(freshPub, "fresh-prev");
        FileTime freshTime = FileTime.from(now.minus(10, ChronoUnit.MINUTES));
        Files.setLastModifiedTime(freshPriv, freshTime);
        Files.setLastModifiedTime(freshPub, freshTime);

        // 4. Old unreferenced files (older than 60-minute grace period) must be removed
        Path stalePriv = priv.resolve("stale-orphan.zip");
        Path stalePub = pub.resolve("stale-orphan.jpg");
        Files.writeString(stalePriv, "stale-zip");
        Files.writeString(stalePub, "stale-prev");
        FileTime staleTime = FileTime.from(now.minus(90, ChronoUnit.MINUTES));
        Files.setLastModifiedTime(stalePriv, staleTime);
        Files.setLastModifiedTime(stalePub, staleTime);

        StorageReconciliationService service = new StorageReconciliationService(componentRepository, storageService, clock, 60);
        int removed = service.reconcile();

        assertThat(removed).isEqualTo(2);
        assertThat(Files.exists(refZipPath)).isTrue();
        assertThat(Files.exists(refOrigPath)).isTrue();
        assertThat(Files.exists(refPrevPath)).isTrue();
        assertThat(Files.exists(oldDelivery)).isTrue();
        assertThat(Files.exists(freshPriv)).isTrue();
        assertThat(Files.exists(freshPub)).isTrue();
        assertThat(Files.exists(stalePriv)).isFalse();
        assertThat(Files.exists(stalePub)).isFalse();
    }
}
