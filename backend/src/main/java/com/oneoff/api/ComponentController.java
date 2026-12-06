package com.oneoff.api;

import com.oneoff.domain.Component;
import com.oneoff.service.ComponentService;
import java.time.Instant;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;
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
        String previewUrl,
        Instant createdAt
    ) {
        public static ComponentPublicResponse from(Component c) {
            return new ComponentPublicResponse(
                c.getId(),
                c.getTitle(),
                c.getDescription(),
                c.getTags() == null ? List.of() : Arrays.asList(c.getTags()),
                c.getCategory().name(),
                c.getStatus().name(),
                c.getDropAt(),
                "/api/components/" + c.getId() + "/preview",
                c.getCreatedAt()
            );
        }
    }

    private final ComponentService componentService;

    public ComponentController(ComponentService componentService) {
        this.componentService = componentService;
    }

    @GetMapping
    public Page<ComponentPublicResponse> list(@PageableDefault(size = 20) Pageable pageable) {
        int clampedSize = Math.min(pageable.getPageSize(), 50);
        Pageable bounded = PageRequest.of(pageable.getPageNumber(), clampedSize, pageable.getSort());
        return componentService.listComponents(bounded).map(ComponentPublicResponse::from);
    }

    @GetMapping("/{id}")
    public ComponentPublicResponse get(@PathVariable UUID id) {
        return ComponentPublicResponse.from(componentService.getComponent(id));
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
