package com.oneoff.api;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.oneoff.domain.Component;
import com.oneoff.domain.ComponentCategory;
import com.oneoff.domain.ComponentStatus;
import com.oneoff.domain.Role;
import com.oneoff.domain.User;
import com.oneoff.repository.UserRepository;
import com.oneoff.security.AuthenticatedUser;
import com.oneoff.service.ComponentService;
import java.time.Clock;
import java.time.Instant;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.web.PageableDefault;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/components")
public class ComponentController {

    public record ComponentPublicResponse(
        UUID id,
        String title,
        @JsonInclude(JsonInclude.Include.NON_NULL) String description,
        @JsonInclude(JsonInclude.Include.NON_NULL) List<String> tags,
        String category,
        String status,
        Instant dropAt,
        Long countdownSeconds,
        String acquiredBy,
        @JsonInclude(JsonInclude.Include.NON_NULL) String previewUrl,
        Instant createdAt
    ) {
        public static ComponentPublicResponse from(Component c, Instant now) {
            return from(c, now, null, false);
        }

        public static ComponentPublicResponse from(Component c, Instant now, String acquiredByHandle) {
            return from(c, now, acquiredByHandle, false);
        }

        public static ComponentPublicResponse fromAdmin(Component c, Instant now) {
            return from(c, now, null, true);
        }

        public static ComponentPublicResponse from(
            Component c,
            Instant now,
            String acquiredByHandle,
            boolean includeUpcomingDetails
        ) {
            ComponentStatus eff = c.effectiveStatus(now);
            boolean redactUpcoming = eff == ComponentStatus.UPCOMING && !includeUpcomingDetails;
            return new ComponentPublicResponse(
                c.getId(),
                c.getTitle(),
                redactUpcoming ? null : c.getDescription(),
                redactUpcoming ? null : (c.getTags() == null ? List.of() : Arrays.asList(c.getTags())),
                c.getCategory().name(),
                eff.name(),
                c.getDropAt(),
                c.countdownSeconds(now),
                eff == ComponentStatus.ACQUIRED ? acquiredByHandle : null,
                redactUpcoming ? null : "/api/components/" + c.getId() + "/preview",
                c.getCreatedAt()
            );
        }
    }

    private final ComponentService componentService;
    private final UserRepository userRepository;
    private final Clock clock;

    public ComponentController(ComponentService componentService, UserRepository userRepository, Clock clock) {
        this.componentService = componentService;
        this.userRepository = userRepository;
        this.clock = clock;
    }

    @GetMapping
    public ResponseEntity<Page<ComponentPublicResponse>> list(
        @RequestParam(required = false) ComponentStatus status,
        @RequestParam(required = false) ComponentCategory category,
        @PageableDefault(size = 20) Pageable pageable,
        @AuthenticationPrincipal AuthenticatedUser user
    ) {
        boolean isAdmin = user != null && user.role() == Role.ADMIN;
        int clampedSize = Math.min(pageable.getPageSize(), 50);
        Pageable bounded = PageRequest.of(pageable.getPageNumber(), clampedSize, pageable.getSort());
        Instant now = clock.instant();
        Page<Component> page = componentService.listComponents(status, category, bounded);
        List<UUID> ownerIds = page.getContent().stream()
            .filter(c -> c.effectiveStatus(now) == ComponentStatus.ACQUIRED && c.getOwnerId() != null)
            .map(Component::getOwnerId)
            .distinct()
            .toList();
        Map<UUID, String> handleMap = ownerIds.isEmpty() ? Map.of()
            : userRepository.findAllById(ownerIds).stream()
                .collect(Collectors.toMap(User::getId, User::getHandle));
        Page<ComponentPublicResponse> mapped = page.map(c -> ComponentPublicResponse.from(
            c, now, c.getOwnerId() == null ? null : handleMap.get(c.getOwnerId()), isAdmin
        ));
        return ResponseEntity.ok()
            .cacheControl(CacheControl.noStore())
            .body(mapped);
    }

    @GetMapping("/{id}")
    public ResponseEntity<ComponentPublicResponse> get(
        @PathVariable UUID id,
        @AuthenticationPrincipal AuthenticatedUser user
    ) {
        boolean isAdmin = user != null && user.role() == Role.ADMIN;
        Instant now = clock.instant();
        Component c = componentService.getComponent(id);
        String handle = (c.effectiveStatus(now) == ComponentStatus.ACQUIRED && c.getOwnerId() != null)
            ? userRepository.findById(c.getOwnerId()).map(User::getHandle).orElse(null)
            : null;
        return ResponseEntity.ok()
            .cacheControl(CacheControl.noStore())
            .body(ComponentPublicResponse.from(c, now, handle, isAdmin));
    }

    @GetMapping("/{id}/preview")
    public ResponseEntity<byte[]> preview(
        @PathVariable UUID id,
        @AuthenticationPrincipal AuthenticatedUser user
    ) {
        boolean isAdmin = user != null && user.role() == Role.ADMIN;
        byte[] bytes = componentService.getPreviewBytes(id, isAdmin);
        return ResponseEntity.ok()
            .contentType(MediaType.IMAGE_JPEG)
            .cacheControl(CacheControl.noStore())
            .body(bytes);
    }
}
