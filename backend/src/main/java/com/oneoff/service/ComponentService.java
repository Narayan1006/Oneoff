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
import java.time.Instant;
import java.util.List;
import java.util.UUID;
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

    private final ComponentRepository componentRepository;
    private final ZipValidator zipValidator;
    private final ImagePreviewProcessor imagePreviewProcessor;
    private final StorageService storageService;

    public ComponentService(
        ComponentRepository componentRepository,
        ZipValidator zipValidator,
        ImagePreviewProcessor imagePreviewProcessor,
        StorageService storageService
    ) {
        this.componentRepository = componentRepository;
        this.zipValidator = zipValidator;
        this.imagePreviewProcessor = imagePreviewProcessor;
        this.storageService = storageService;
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
                Instant.now()
            );
            return componentRepository.save(component);
        } catch (IOException ex) {
            throw new IllegalStateException("Failed to store component files.");
        }
    }

    @Transactional(readOnly = true)
    public Page<Component> listComponents(Pageable pageable) {
        return componentRepository.findAllByOrderByCreatedAtDesc(pageable);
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
}
