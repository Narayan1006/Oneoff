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
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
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
            admin.id()
        );
        return ResponseEntity.status(HttpStatus.CREATED)
            .body(ComponentPublicResponse.from(created, clock.instant()));
    }

    @PutMapping("/{id}/schedule")
    @PreAuthorize("hasRole('ADMIN')")
    public ComponentPublicResponse schedule(
        @PathVariable UUID id,
        @Valid @RequestBody ScheduleRequest request
    ) {
        Component updated = componentService.scheduleComponent(id, request.dropAt());
        return ComponentPublicResponse.from(updated, clock.instant());
    }
}
