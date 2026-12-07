package com.oneoff.service;

import com.oneoff.domain.Component;
import com.oneoff.domain.ComponentCategory;
import com.oneoff.domain.ComponentStatus;
import com.oneoff.repository.ComponentRepository;
import com.oneoff.storage.ImagePreviewProcessor;
import com.oneoff.storage.ImagePreviewProcessor.ProcessedImage;
import com.oneoff.storage.StorageService;
import com.oneoff.storage.ZipValidator;
import com.oneoff.storage.ZipValidator.InvalidUploadException;
import com.oneoff.storage.ZipValidator.ValidatedZip;
import java.io.IOException;
import java.io.InputStream;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.List;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

@Service
public class ComponentService {

    public static class ResourceNotFoundException extends RuntimeException {
        public ResourceNotFoundException(String message) { super(message); }
    }

    public static class StateConflictException extends RuntimeException {
        public StateConflictException(String message) { super(message); }
    }

    public static class InvalidScheduleException extends RuntimeException {
        public InvalidScheduleException(String message) { super(message); }
    }

    private final ComponentRepository componentRepository;
    private final ZipValidator zipValidator;
    private final ImagePreviewProcessor imagePreviewProcessor;
    private final StorageService storageService;
    private final Clock clock;
    private final int dropsPerDay;
    private final LocalTime dropLocalTime;
    private final ZoneId dropZoneId;

    public ComponentService(
        ComponentRepository componentRepository,
        ZipValidator zipValidator,
        ImagePreviewProcessor imagePreviewProcessor,
        StorageService storageService,
        Clock clock,
        @Value("${oneoff.drops.per-day:2}") int dropsPerDay,
        @Value("${oneoff.drops.time-local:20:00}") String dropTimeLocalStr,
        @Value("${oneoff.drops.zone-id:Asia/Kolkata}") String dropZoneIdStr
    ) {
        this.componentRepository = componentRepository;
        this.zipValidator = zipValidator;
        this.imagePreviewProcessor = imagePreviewProcessor;
        this.storageService = storageService;
        this.clock = clock;
        this.dropsPerDay = dropsPerDay;
        this.dropLocalTime = LocalTime.parse(dropTimeLocalStr);
        this.dropZoneId = ZoneId.of(dropZoneIdStr);
    }

    @Transactional
    public Component uploadComponent(
        String title,
        String description,
        List<String> tags,
        ComponentCategory category,
        Instant dropAt,
        MultipartFile zipFile,
        MultipartFile imageFile,
        UUID adminUserId
    ) {
        if (zipFile == null || zipFile.isEmpty()) {
            throw new InvalidUploadException("Source zip file is required.");
        }
        if (imageFile == null || imageFile.isEmpty()) {
            throw new InvalidUploadException("Screenshot image file is required.");
        }
        Instant now = clock.instant();
        if (dropAt != null && !dropAt.isAfter(now)) {
            throw new InvalidScheduleException("dropAt must be in the future.");
        }

        byte[] zipBytes;
        ValidatedZip validatedZip;
        try (InputStream zis = zipFile.getInputStream()) {
            validatedZip = zipValidator.validate(zis);
            zipBytes = zipFile.getBytes();
        } catch (IOException ex) {
            throw new InvalidUploadException("Failed to read uploaded zip file.");
        }

        ProcessedImage processedImage;
        try (InputStream iis = imageFile.getInputStream()) {
            processedImage = imagePreviewProcessor.process(iis);
        } catch (IOException ex) {
            throw new InvalidUploadException("Failed to read uploaded image file.");
        }

        try {
            String sourceKey = storageService.savePrivateFile(zipBytes, ".zip");
            String origImgKey = storageService.savePrivateFile(processedImage.originalBytes(), processedImage.originalExtension());
            String previewKey = storageService.savePublicPreview(processedImage.previewJpegBytes(), ".jpg");

            String[] tagArray = tags == null ? new String[0]
                : tags.stream().map(String::trim).filter(s -> !s.isEmpty()).toArray(String[]::new);

            Component component = new Component(
                UUID.randomUUID(),
                title.trim(),
                description.trim(),
                tagArray,
                category,
                ComponentStatus.UPCOMING,
                dropAt,
                previewKey,
                origImgKey,
                sourceKey,
                validatedZip.sha256(),
                adminUserId,
                now
            );
            return componentRepository.save(component);
        } catch (IOException ex) {
            throw new IllegalStateException("Failed to store component files.");
        }
    }

    @Transactional(readOnly = true)
    public Page<Component> listComponents(ComponentStatus status, ComponentCategory category, Pageable pageable) {
        Instant now = clock.instant();
        if (status == ComponentStatus.AVAILABLE) {
            return componentRepository.findAvailableOrdered(category, now, pageable);
        }
        if (status == ComponentStatus.UPCOMING) {
            return componentRepository.findUpcomingOrdered(category, now, pageable);
        }
        if (status == ComponentStatus.ACQUIRED) {
            return componentRepository.findAcquiredOrdered(category, pageable);
        }
        return componentRepository.findPublicFiltered(status, category, now, pageable);
    }

    @Transactional(readOnly = true)
    public Component getComponent(UUID id) {
        return componentRepository.findById(id)
            .orElseThrow(() -> new ResourceNotFoundException("Component not found."));
    }

    @Transactional(readOnly = true)
    public byte[] getPreviewBytes(UUID id) {
        Component component = getComponent(id);
        try {
            return storageService.readPublicPreview(component.getPreviewPath());
        } catch (IOException | IllegalArgumentException ex) {
            throw new ResourceNotFoundException("Preview not found.");
        }
    }

    @Transactional
    public Component scheduleComponent(UUID id, Instant dropAt) {
        Instant now = clock.instant();
        Component component = getComponent(id);
        if (component.effectiveStatus(now) != ComponentStatus.UPCOMING) {
            throw new StateConflictException("Only UPCOMING components can be scheduled or rescheduled.");
        }
        if (dropAt == null || !dropAt.isAfter(now)) {
            throw new InvalidScheduleException("dropAt must be in the future.");
        }
        component.scheduleDrop(dropAt);
        return componentRepository.save(component);
    }

    @Transactional(readOnly = true)
    public List<Component> getUpcomingSchedule() {
        return componentRepository.findUpcomingSchedule(clock.instant());
    }

    @Transactional
    public List<Component> autoAssignSchedule() {
        Instant now = clock.instant();
        List<Component> unscheduled = componentRepository.findUnscheduledUpcoming();
        if (unscheduled.isEmpty()) {
            return List.of();
        }

        LocalDate candidateDate = ZonedDateTime.ofInstant(now, dropZoneId).toLocalDate();
        int idx = 0;
        while (idx < unscheduled.size()) {
            Instant slot = ZonedDateTime.of(candidateDate, dropLocalTime, dropZoneId).toInstant();
            if (slot.isAfter(now)) {
                long existing = componentRepository.countByDropAt(slot);
                long free = Math.max(0, dropsPerDay - existing);
                for (long s = 0; s < free && idx < unscheduled.size(); s++) {
                    unscheduled.get(idx).scheduleDrop(slot);
                    idx++;
                }
            }
            candidateDate = candidateDate.plusDays(1);
        }
        return componentRepository.saveAll(unscheduled);
    }
}
