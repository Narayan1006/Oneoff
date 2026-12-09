package com.oneoff.api;

import com.oneoff.api.ComponentController.ComponentPublicResponse;
import com.oneoff.domain.Component;
import com.oneoff.domain.ComponentCategory;
import com.oneoff.security.AuthenticatedUser;
import com.oneoff.service.ComponentService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api/admin/components")
public class AdminComponentController {

    public record UploadMetadataRequest(
        @NotBlank @Size(max = 160) String title,
        @NotBlank @Size(max = 5000) String description,
        @Size(max = 20) List<@NotBlank @Size(max = 32) String> tags,
        @NotNull ComponentCategory category,
        Instant dropAt
    ) {}

    public record EditMetadataRequest(
        @NotBlank @Size(max = 160) String title,
        @NotBlank @Size(max = 5000) String description,
        @Size(max = 20) List<@NotBlank @Size(max = 32) String> tags,
        @NotNull ComponentCategory category
    ) {}

    public record ScheduleRequest(@NotNull Instant dropAt) {}

    private final ComponentService componentService;
    private final Clock clock;

    public AdminComponentController(ComponentService componentService, Clock clock) {
        this.componentService = componentService;
        this.clock = clock;
    }

    @PostMapping(consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<ComponentPublicResponse> upload(
        @Valid @RequestPart("metadata") UploadMetadataRequest metadata,
        @RequestPart("zip") MultipartFile zipFile,
        @RequestPart("image") MultipartFile imageFile,
        @AuthenticationPrincipal AuthenticatedUser admin
    ) {
        Component created = componentService.uploadComponent(
            metadata.title(),
            metadata.description(),
            metadata.tags(),
            metadata.category(),
            metadata.dropAt(),
            zipFile,
            imageFile,
            admin.id(),
            admin.username()
        );
        return ResponseEntity.status(HttpStatus.CREATED)
            .body(ComponentPublicResponse.fromAdmin(created, clock.instant()));
    }

    @GetMapping("/{id}/preview")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<byte[]> adminPreview(@PathVariable UUID id) {
        byte[] bytes = componentService.getPreviewBytes(id, true);
        return ResponseEntity.ok()
            .contentType(MediaType.IMAGE_JPEG)
            .cacheControl(CacheControl.noStore())
            .body(bytes);
    }

    @PatchMapping("/{id}")
    @PreAuthorize("hasRole('ADMIN')")
    public ComponentPublicResponse editMetadata(
        @PathVariable UUID id,
        @Valid @RequestBody EditMetadataRequest request,
        @AuthenticationPrincipal AuthenticatedUser admin
    ) {
        Component updated = componentService.updateComponentMetadata(
            id,
            request.title(),
            request.description(),
            request.tags(),
            request.category(),
            admin.id(),
            admin.username()
        );
        return ComponentPublicResponse.fromAdmin(updated, clock.instant());
    }

    @PutMapping(value = "/{id}/files", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @PreAuthorize("hasRole('ADMIN')")
    public ComponentPublicResponse replaceFiles(
        @PathVariable UUID id,
        @RequestPart(value = "zip", required = false) MultipartFile zipFile,
        @RequestPart(value = "image", required = false) MultipartFile imageFile,
        @AuthenticationPrincipal AuthenticatedUser admin
    ) {
        Component updated = componentService.replaceComponentFiles(
            id,
            zipFile,
            imageFile,
            admin.id(),
            admin.username()
        );
        return ComponentPublicResponse.fromAdmin(updated, clock.instant());
    }

    @DeleteMapping("/{id}")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<Void> delete(
        @PathVariable UUID id,
        @AuthenticationPrincipal AuthenticatedUser admin
    ) {
        componentService.deleteComponent(id, admin.id(), admin.username());
        return ResponseEntity.noContent().build();
    }

    @PutMapping("/{id}/schedule")
    @PreAuthorize("hasRole('ADMIN')")
    public ComponentPublicResponse schedule(
        @PathVariable UUID id,
        @Valid @RequestBody ScheduleRequest request,
        @AuthenticationPrincipal AuthenticatedUser admin
    ) {
        Component updated = componentService.scheduleComponent(id, request.dropAt(), admin.id(), admin.username());
        return ComponentPublicResponse.from(updated, clock.instant());
    }
}
