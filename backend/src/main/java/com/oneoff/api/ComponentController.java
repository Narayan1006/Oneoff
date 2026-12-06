package com.oneoff.api;

import com.oneoff.domain.Component;
import com.oneoff.domain.ComponentCategory;
import com.oneoff.domain.ComponentStatus;
import com.oneoff.domain.User;
import com.oneoff.repository.UserRepository;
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
        String description,
        List<String> tags,
        String category,
        String status,
        Instant dropAt,
        Long countdownSeconds,
        String acquiredBy,
        String previewUrl,
        Instant createdAt
    ) {
        public static ComponentPublicResponse from(Component c, Instant now) {
            return from(c, now, null);
        }

        public static ComponentPublicResponse from(Component c, Instant now, String acquiredByHandle) {
            ComponentStatus eff = c.effectiveStatus(now);
            return new ComponentPublicResponse(
                c.getId(),
                c.getTitle(),
                c.getDescription(),
                c.getTags() == null ? List.of() : Arrays.asList(c.getTags()),
                c.getCategory().name(),
                eff.name(),
                c.getDropAt(),
                c.countdownSeconds(now),
                eff == ComponentStatus.ACQUIRED ? acquiredByHandle : null,
                "/api/components/" + c.getId() + "/preview",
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
    public Page<ComponentPublicResponse> list(
        @RequestParam(required = false) ComponentStatus status,
        @RequestParam(required = false) ComponentCategory category,
        @PageableDefault(size = 20) Pageable pageable
    ) {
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
        return page.map(c -> ComponentPublicResponse.from(
            c, now, c.getOwnerId() == null ? null : handleMap.get(c.getOwnerId())
        ));
    }

    @GetMapping("/{id}")
    public ComponentPublicResponse get(@PathVariable UUID id) {
        Instant now = clock.instant();
        Component c = componentService.getComponent(id);
        String handle = (c.effectiveStatus(now) == ComponentStatus.ACQUIRED && c.getOwnerId() != null)
            ? userRepository.findById(c.getOwnerId()).map(User::getHandle).orElse(null)
            : null;
        return ComponentPublicResponse.from(c, now, handle);
    }

    @GetMapping("/{id}/preview")
    public ResponseEntity<byte[]> preview(@PathVariable UUID id) {
        byte[] bytes = componentService.getPreviewBytes(id);
        return ResponseEntity.ok()
            .contentType(MediaType.IMAGE_JPEG)
            .cacheControl(CacheControl.noStore())
            .body(bytes);
    }
}
