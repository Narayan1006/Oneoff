package com.oneoff.service;

import com.oneoff.domain.AdminAuditEvent;
import com.oneoff.domain.Component;
import com.oneoff.domain.ComponentCategory;
import com.oneoff.domain.ComponentStatus;
import com.oneoff.repository.AdminAuditEventRepository;
import com.oneoff.repository.ClaimRepository;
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
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.multipart.MultipartFile;
import tools.jackson.databind.ObjectMapper;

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
    private final ClaimRepository claimRepository;
    private final AdminAuditEventRepository auditEventRepository;
    private final ZipValidator zipValidator;
    private final ImagePreviewProcessor imagePreviewProcessor;
    private final StorageService storageService;
    private final ObjectMapper objectMapper;
    private final Clock clock;
    private final int dropsPerDay;
    private final LocalTime dropLocalTime;
    private final ZoneId dropZoneId;

    public ComponentService(
        ComponentRepository componentRepository,
        ClaimRepository claimRepository,
        AdminAuditEventRepository auditEventRepository,
        ZipValidator zipValidator,
        ImagePreviewProcessor imagePreviewProcessor,
        StorageService storageService,
        ObjectMapper objectMapper,
        Clock clock,
        @Value("${oneoff.drops.per-day:2}") int dropsPerDay,
        @Value("${oneoff.drops.time-local:20:00}") String dropTimeLocalStr,
        @Value("${oneoff.drops.zone-id:Asia/Kolkata}") String dropZoneIdStr
    ) {
        this.componentRepository = componentRepository;
        this.claimRepository = claimRepository;
        this.auditEventRepository = auditEventRepository;
        this.zipValidator = zipValidator;
        this.imagePreviewProcessor = imagePreviewProcessor;
        this.storageService = storageService;
        this.objectMapper = objectMapper;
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
        return uploadComponent(title, description, tags, category, dropAt, zipFile, imageFile, adminUserId, "admin");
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
        UUID adminUserId,
        String adminUsername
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
            Component saved = componentRepository.save(component);
            Map<String, Object> auditDetails = new LinkedHashMap<>();
            auditDetails.put("category", category.name());
            auditDetails.put("dropAt", dropAt != null ? dropAt.toString() : null);
            auditDetails.put("sha256", validatedZip.sha256());
            recordAudit(adminUserId, adminUsername, AdminAuditEvent.Action.UPLOAD, saved.getId(), saved.getTitle(), auditDetails, now);
            return saved;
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
        return getPreviewBytes(id, false);
    }

    @Transactional(readOnly = true)
    public byte[] getPreviewBytes(UUID id, boolean isAdmin) {
        Component component = getComponent(id);
        if (!isAdmin && component.effectiveStatus(clock.instant()) == ComponentStatus.UPCOMING) {
            throw new ResourceNotFoundException("Preview not found.");
        }
        try {
            return storageService.readPublicPreview(component.getPreviewPath());
        } catch (IOException | IllegalArgumentException ex) {
            throw new ResourceNotFoundException("Preview not found.");
        }
    }

    @Transactional
    public Component scheduleComponent(UUID id, Instant dropAt) {
        return scheduleComponent(id, dropAt, null, "admin");
    }

    @Transactional
    public Component scheduleComponent(UUID id, Instant dropAt, UUID actorId, String actorUsername) {
        Instant now = clock.instant();
        Component component = componentRepository.findByIdForUpdate(id)
            .orElseThrow(() -> new ResourceNotFoundException("Component not found."));
        if (component.effectiveStatus(now) != ComponentStatus.UPCOMING) {
            throw new StateConflictException("Only UPCOMING components can be scheduled or rescheduled.");
        }
        if (dropAt == null || !dropAt.isAfter(now)) {
            throw new InvalidScheduleException("dropAt must be in the future.");
        }
        component.scheduleDrop(dropAt);
        Component saved = componentRepository.save(component);
        if (actorId != null) {
            recordAudit(actorId, actorUsername, AdminAuditEvent.Action.SCHEDULE, saved.getId(), saved.getTitle(),
                Map.of("dropAt", dropAt.toString()), now);
        }
        return saved;
    }

    @Transactional(readOnly = true)
    public List<Component> getUpcomingSchedule() {
        return componentRepository.findUpcomingSchedule(clock.instant());
    }

    @Transactional
    public List<Component> autoAssignSchedule() {
        return autoAssignSchedule(null, "admin");
    }

    @Transactional
    public List<Component> autoAssignSchedule(UUID actorId, String actorUsername) {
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
        List<Component> saved = componentRepository.saveAll(unscheduled);
        if (actorId != null && !saved.isEmpty()) {
            recordAudit(actorId, actorUsername, AdminAuditEvent.Action.AUTO_ASSIGN, null,
                saved.size() + " components", Map.of("count", saved.size()), now);
        }
        return saved;
    }

    @Transactional
    public Component updateComponentMetadata(
        UUID id,
        String title,
        String description,
        List<String> tags,
        ComponentCategory category,
        UUID actorId,
        String actorUsername
    ) {
        Instant now = clock.instant();
        Component component = componentRepository.findByIdForUpdate(id)
            .orElseThrow(() -> new ResourceNotFoundException("Component not found."));
        ComponentStatus effective = component.effectiveStatus(now);
        if (effective != ComponentStatus.UPCOMING && effective != ComponentStatus.AVAILABLE) {
            throw new StateConflictException("Only UPCOMING or AVAILABLE components can be edited.");
        }
        if (claimRepository.existsByComponentId(id)) {
            throw new StateConflictException("Components with claim history cannot be edited.");
        }

        String[] tagArray = tags == null ? new String[0]
            : tags.stream().map(String::trim).filter(s -> !s.isEmpty()).toArray(String[]::new);
        component.updateMetadata(title.trim(), description.trim(), tagArray, category);
        Component saved = componentRepository.save(component);
        recordAudit(actorId, actorUsername, AdminAuditEvent.Action.EDIT_METADATA, saved.getId(), saved.getTitle(),
            Map.of("category", category.name(), "tagsCount", tagArray.length), now);
        return saved;
    }

    @Transactional
    public Component replaceComponentFiles(
        UUID id,
        MultipartFile zipFile,
        MultipartFile imageFile,
        UUID actorId,
        String actorUsername
    ) {
        boolean hasZip = zipFile != null && !zipFile.isEmpty();
        boolean hasImage = imageFile != null && !imageFile.isEmpty();
        if (!hasZip && !hasImage) {
            throw new InvalidUploadException("At least one replacement file (zip or image) is required.");
        }

        Instant now = clock.instant();
        Component component = componentRepository.findByIdForUpdate(id)
            .orElseThrow(() -> new ResourceNotFoundException("Component not found."));
        if (component.effectiveStatus(now) != ComponentStatus.UPCOMING) {
            throw new StateConflictException("Files can only be replaced on UPCOMING components.");
        }
        if (claimRepository.existsByComponentId(id)) {
            throw new StateConflictException("Components with claim history cannot have files replaced.");
        }

        byte[] newZipBytes = null;
        String newSha256 = null;
        if (hasZip) {
            try (InputStream zis = zipFile.getInputStream()) {
                ValidatedZip validated = zipValidator.validate(zis);
                newZipBytes = zipFile.getBytes();
                newSha256 = validated.sha256();
            } catch (IOException ex) {
                throw new InvalidUploadException("Failed to read uploaded zip file.");
            }
        }

        ProcessedImage processedImage = null;
        if (hasImage) {
            try (InputStream iis = imageFile.getInputStream()) {
                processedImage = imagePreviewProcessor.process(iis);
            } catch (IOException ex) {
                throw new InvalidUploadException("Failed to read uploaded image file.");
            }
        }

        List<String> newPrivateKeys = new ArrayList<>();
        List<String> newPublicKeys = new ArrayList<>();
        List<String> oldPrivateKeys = new ArrayList<>();
        List<String> oldPublicKeys = new ArrayList<>();

        try {
            if (hasZip) {
                String newZipKey = storageService.savePrivateFile(newZipBytes, ".zip");
                newPrivateKeys.add(newZipKey);
                oldPrivateKeys.add(component.getSourceZipPath());
                component.replaceSourceZip(newZipKey, newSha256);
            }
            if (hasImage) {
                String newOrigKey = storageService.savePrivateFile(processedImage.originalBytes(), processedImage.originalExtension());
                String newPreviewKey = storageService.savePublicPreview(processedImage.previewJpegBytes(), ".jpg");
                newPrivateKeys.add(newOrigKey);
                newPublicKeys.add(newPreviewKey);
                oldPrivateKeys.add(component.getOriginalImagePath());
                oldPublicKeys.add(component.getPreviewPath());
                component.replacePreviewImages(newPreviewKey, newOrigKey);
            }

            Component saved = componentRepository.save(component);
            Map<String, Object> details = new LinkedHashMap<>();
            details.put("replacedZip", hasZip);
            details.put("replacedImage", hasImage);
            details.put("sha256", saved.getSourceSha256());
            recordAudit(actorId, actorUsername, AdminAuditEvent.Action.REPLACE_FILES, saved.getId(), saved.getTitle(), details, now);
            deleteFilesAfterCommit(oldPrivateKeys, oldPublicKeys);
            return saved;
        } catch (IOException | RuntimeException ex) {
            newPrivateKeys.forEach(storageService::deletePrivateFile);
            newPublicKeys.forEach(storageService::deletePublicPreview);
            if (ex instanceof RuntimeException re) {
                throw re;
            }
            throw new IllegalStateException("Failed to store replacement component files.");
        }
    }

    @Transactional
    public void deleteComponent(UUID id, UUID actorId, String actorUsername) {
        Instant now = clock.instant();
        Component component = componentRepository.findByIdForUpdate(id)
            .orElseThrow(() -> new ResourceNotFoundException("Component not found."));
        ComponentStatus effective = component.effectiveStatus(now);
        if (effective != ComponentStatus.UPCOMING && effective != ComponentStatus.AVAILABLE) {
            throw new StateConflictException("Only UPCOMING or unclaimed AVAILABLE components can be deleted.");
        }
        if (claimRepository.existsByComponentId(id)) {
            throw new StateConflictException("Components with claim history cannot be deleted.");
        }

        List<String> privateKeys = List.of(component.getSourceZipPath(), component.getOriginalImagePath());
        List<String> publicKeys = List.of(component.getPreviewPath());
        String title = component.getTitle();

        recordAudit(actorId, actorUsername, AdminAuditEvent.Action.DELETE, id, title,
            Map.of("statusAtDelete", effective.name()), now);
        componentRepository.delete(component);
        deleteFilesAfterCommit(privateKeys, publicKeys);
    }

    private void recordAudit(
        UUID actorId,
        String actorUsername,
        AdminAuditEvent.Action action,
        UUID componentId,
        String componentTitle,
        Map<String, Object> details,
        Instant now
    ) {
        if (actorId == null) {
            return;
        }
        String json;
        try {
            json = objectMapper.writeValueAsString(details);
        } catch (Exception ex) {
            json = "{}";
        }
        auditEventRepository.save(new AdminAuditEvent(
            UUID.randomUUID(),
            actorId,
            actorUsername != null ? actorUsername : "admin",
            action,
            componentId,
            componentTitle,
            json,
            now
        ));
    }

    private void deleteFilesAfterCommit(List<String> privateKeys, List<String> publicKeys) {
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    privateKeys.forEach(storageService::deletePrivateFile);
                    publicKeys.forEach(storageService::deletePublicPreview);
                }
            });
        } else {
            privateKeys.forEach(storageService::deletePrivateFile);
            publicKeys.forEach(storageService::deletePublicPreview);
        }
    }
}
