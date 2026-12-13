package com.oneoff.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.oneoff.domain.Component;
import com.oneoff.domain.ComponentCategory;
import com.oneoff.domain.ComponentStatus;
import com.oneoff.repository.AdminAuditEventRepository;
import com.oneoff.repository.ClaimRepository;
import com.oneoff.repository.ComponentRepository;
import com.oneoff.storage.ImagePreviewProcessor;
import com.oneoff.storage.StorageService;
import com.oneoff.storage.ZipValidator;
import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.UUID;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import tools.jackson.databind.ObjectMapper;

class ComponentServiceReplaceFailureTest {

    @TempDir
    Path tempDir;

    @Test
    void databaseFailureDuringReplaceKeepsOldFilesAndLeavesNoOrphans() throws Exception {
        Path priv = tempDir.resolve("private");
        Path pub = tempDir.resolve("public-previews");
        StorageService storageService = new StorageService(priv.toString(), pub.toString());

        String oldZipKey = storageService.savePrivateFile("old-zip".getBytes(StandardCharsets.UTF_8), ".zip");
        String oldOrigKey = storageService.savePrivateFile("old-orig".getBytes(StandardCharsets.UTF_8), ".png");
        String oldPrevKey = storageService.savePublicPreview("old-prev".getBytes(StandardCharsets.UTF_8), ".jpg");

        UUID compId = UUID.randomUUID();
        Instant now = Instant.parse("2026-12-09T12:00:00Z");
        Component existing = new Component(
            compId,
            "Title",
            "Desc",
            new String[] { "ui" },
            ComponentCategory.card,
            ComponentStatus.UPCOMING,
            now.plusSeconds(3600),
            oldPrevKey,
            oldOrigKey,
            oldZipKey,
            "oldsha",
            null,
            now
        );

        ComponentRepository componentRepository = mock(ComponentRepository.class);
        ClaimRepository claimRepository = mock(ClaimRepository.class);
        AdminAuditEventRepository auditRepo = mock(AdminAuditEventRepository.class);
        when(componentRepository.findByIdForUpdate(compId)).thenReturn(Optional.of(existing));
        when(claimRepository.existsByComponentId(compId)).thenReturn(false);
        when(componentRepository.save(any(Component.class)))
            .thenThrow(new DataAccessResourceFailureException("Simulated DB write failure"));

        ComponentService service = new ComponentService(
            componentRepository,
            claimRepository,
            auditRepo,
            new ZipValidator(5_242_880, 200, 2_097_152, 20_971_520, 100.0),
            new ImagePreviewProcessor(5_242_880, 4096, 4096, 16_777_216L, 1200, 0.85f, "ONEOFF", 0.24f),
            storageService,
            new ObjectMapper(),
            Clock.fixed(now, ZoneOffset.UTC),
            1,
            "20:00",
            "Asia/Kolkata"
        );

        ByteArrayOutputStream zipBaos = new ByteArrayOutputStream();
        try (ZipOutputStream zos = new ZipOutputStream(zipBaos)) {
            zos.putNextEntry(new ZipEntry("Component.jsx"));
            zos.write("export default function C(){return <div/>;}\n".getBytes(StandardCharsets.UTF_8));
            zos.closeEntry();
            zos.putNextEntry(new ZipEntry("README.md"));
            zos.write("# Comp\n".getBytes(StandardCharsets.UTF_8));
            zos.closeEntry();
        }
        BufferedImage img = new BufferedImage(400, 300, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = img.createGraphics();
        g.setColor(Color.BLUE);
        g.fillRect(0, 0, 400, 300);
        g.dispose();
        ByteArrayOutputStream pngBaos = new ByteArrayOutputStream();
        ImageIO.write(img, "png", pngBaos);

        MockMultipartFile newZip = new MockMultipartFile("zip", "new.zip", "application/zip", zipBaos.toByteArray());
        MockMultipartFile newPng = new MockMultipartFile("image", "new.png", MediaType.IMAGE_PNG_VALUE, pngBaos.toByteArray());

        assertThatThrownBy(() -> service.replaceComponentFiles(compId, newZip, newPng, UUID.randomUUID(), "admin"))
            .isInstanceOf(DataAccessResourceFailureException.class);

        // Old files must remain intact, and zero new orphan files may remain
        assertThat(Files.exists(priv.resolve(oldZipKey))).isTrue();
        assertThat(Files.exists(priv.resolve(oldOrigKey))).isTrue();
        assertThat(Files.exists(pub.resolve(oldPrevKey))).isTrue();
        try (var privStream = Files.list(priv); var pubStream = Files.list(pub)) {
            assertThat(privStream.filter(Files::isRegularFile).count()).isEqualTo(2);
            assertThat(pubStream.filter(Files::isRegularFile).count()).isEqualTo(1);
        }
    }
}
