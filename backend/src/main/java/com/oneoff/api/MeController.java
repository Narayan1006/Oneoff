package com.oneoff.api;

import com.oneoff.api.AuthController.RateLimitExceededException;
import com.oneoff.security.AuthenticatedUser;
import com.oneoff.security.ClientIpResolver;
import com.oneoff.security.RateLimitService;
import com.oneoff.service.ClaimService;
import com.oneoff.service.ClaimService.ClaimResponse;
import com.oneoff.service.ClaimService.QuotaResponse;
import com.oneoff.service.DeliveryService;
import com.oneoff.service.DeliveryService.OwnedComponentSummary;
import com.oneoff.service.DeliveryService.PreparedDownload;
import jakarta.servlet.http.HttpServletRequest;
import java.io.InputStream;
import java.nio.file.Files;
import java.util.List;
import java.util.Locale;
import java.util.OptionalLong;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody;

@RestController
@RequestMapping("/api/me")
public class MeController {

    public record MeResponse(UUID id, String handle, String role) {}

    private final ClaimService claimService;
    private final DeliveryService deliveryService;
    private final RateLimitService rateLimitService;
    private final ClientIpResolver clientIpResolver;
    private final int downloadMaxRequests;
    private final long downloadWindowSeconds;

    public MeController(
        ClaimService claimService,
        DeliveryService deliveryService,
        RateLimitService rateLimitService,
        ClientIpResolver clientIpResolver,
        @Value("${oneoff.rate-limit.download.max-requests:10}") int downloadMaxRequests,
        @Value("${oneoff.rate-limit.download.window-seconds:60}") long downloadWindowSeconds
    ) {
        this.claimService = claimService;
        this.deliveryService = deliveryService;
        this.rateLimitService = rateLimitService;
        this.clientIpResolver = clientIpResolver;
        this.downloadMaxRequests = downloadMaxRequests;
        this.downloadWindowSeconds = downloadWindowSeconds;
    }

    @GetMapping
    public MeResponse me(@AuthenticationPrincipal AuthenticatedUser user) {
        return new MeResponse(user.id(), user.handleOrUsername(), user.role().name());
    }

    @GetMapping("/claims")
    public List<ClaimResponse> myClaims(@AuthenticationPrincipal AuthenticatedUser user) {
        return claimService.getMyClaims(user.id());
    }

    @GetMapping("/quota")
    public QuotaResponse myQuota(@AuthenticationPrincipal AuthenticatedUser user) {
        return claimService.getMyQuota(user.id());
    }

    @GetMapping("/components")
    public ResponseEntity<List<OwnedComponentSummary>> listOwnedComponents(
        @AuthenticationPrincipal AuthenticatedUser user
    ) {
        return ResponseEntity.ok(deliveryService.listOwnedComponents(user.id()));
    }

    @GetMapping("/components/{id}/download")
    public ResponseEntity<StreamingResponseBody> downloadComponent(
        @PathVariable("id") UUID componentId,
        @AuthenticationPrincipal AuthenticatedUser user,
        HttpServletRequest request
    ) {
        OptionalLong retryAfter = rateLimitService.tryConsume(
            "download:" + user.id(),
            downloadMaxRequests,
            downloadWindowSeconds
        );
        if (retryAfter.isPresent()) {
            throw new RateLimitExceededException(retryAfter.getAsLong());
        }

        PreparedDownload prepared = deliveryService.prepareDownload(componentId, user.id());
        String clientIp = clientIpResolver.resolve(request);
        String userAgent = request.getHeader(HttpHeaders.USER_AGENT);
        deliveryService.recordDownload(
            prepared.delivery().getId(),
            user.id(),
            prepared.delivery().getCurrentVersion(),
            clientIp,
            userAgent
        );

        String filename = sanitizeFilename(prepared.component().getTitle(), componentId) + ".zip";
        StreamingResponseBody stream = outputStream -> {
            try (InputStream in = Files.newInputStream(prepared.zipPath())) {
                in.transferTo(outputStream);
            }
        };

        return ResponseEntity.ok()
            .contentType(MediaType.parseMediaType("application/zip"))
            .contentLength(prepared.contentLength())
            .header(HttpHeaders.CACHE_CONTROL, "no-store")
            .header("X-Content-Type-Options", "nosniff")
            .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"" + filename + "\"")
            .body(stream);
    }

    static String sanitizeFilename(String title, UUID componentId) {
        String slug = (title == null ? "" : title)
            .toLowerCase(Locale.ROOT)
            .replaceAll("[^a-z0-9]+", "-")
            .replaceAll("^-+|-+$", "");
        if (slug.isEmpty()) {
            return "component-" + componentId;
        }
        return slug.length() > 64 ? slug.substring(0, 64).replaceAll("-+$", "") : slug;
    }
}
