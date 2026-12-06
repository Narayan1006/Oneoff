package com.oneoff.api;

import com.oneoff.api.AuthController.RateLimitExceededException;
import com.oneoff.security.AuthenticatedUser;
import com.oneoff.security.RateLimitService;
import com.oneoff.service.ClaimService;
import com.oneoff.service.ClaimService.ClaimResponse;
import com.oneoff.service.ClaimService.ConfirmResult;
import java.util.OptionalLong;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api")
public class ClaimController {

    private static final Pattern IDEMPOTENCY_KEY_PATTERN = Pattern.compile("^[a-zA-Z0-9_-]{8,64}$");

    private final ClaimService claimService;
    private final RateLimitService rateLimitService;
    private final int holdMaxRequests;
    private final long holdWindowSeconds;
    private final int confirmMaxRequests;
    private final long confirmWindowSeconds;

    public ClaimController(
        ClaimService claimService,
        RateLimitService rateLimitService,
        @Value("${oneoff.rate-limit.hold.max-requests:30}") int holdMaxRequests,
        @Value("${oneoff.rate-limit.hold.window-seconds:60}") long holdWindowSeconds,
        @Value("${oneoff.rate-limit.confirm.max-requests:30}") int confirmMaxRequests,
        @Value("${oneoff.rate-limit.confirm.window-seconds:60}") long confirmWindowSeconds
    ) {
        this.claimService = claimService;
        this.rateLimitService = rateLimitService;
        this.holdMaxRequests = holdMaxRequests;
        this.holdWindowSeconds = holdWindowSeconds;
        this.confirmMaxRequests = confirmMaxRequests;
        this.confirmWindowSeconds = confirmWindowSeconds;
    }

    @PostMapping("/components/{id}/holds")
    public ResponseEntity<ClaimResponse> createHold(
        @PathVariable UUID id,
        @AuthenticationPrincipal AuthenticatedUser user
    ) {
        enforceRateLimit("hold:" + user.id(), holdMaxRequests, holdWindowSeconds);
        ClaimResponse response = claimService.hold(user.id(), id);
        return ResponseEntity.status(HttpStatus.CREATED).body(response);
    }

    @PostMapping("/claims/{id}/confirm")
    public ResponseEntity<ClaimResponse> confirm(
        @PathVariable UUID id,
        @RequestHeader("Idempotency-Key") String idempotencyKey,
        @AuthenticationPrincipal AuthenticatedUser user
    ) {
        if (idempotencyKey == null || !IDEMPOTENCY_KEY_PATTERN.matcher(idempotencyKey).matches()) {
            throw new IllegalArgumentException("Invalid Idempotency-Key header.");
        }
        enforceRateLimit("confirm:" + user.id(), confirmMaxRequests, confirmWindowSeconds);
        ConfirmResult result = claimService.confirm(user.id(), id, idempotencyKey);
        ResponseEntity.BodyBuilder builder = ResponseEntity.ok();
        if (result.replayed()) {
            builder.header("Idempotent-Replay", "true");
        }
        return builder.body(result.response());
    }

    @DeleteMapping("/claims/{id}")
    public ClaimResponse cancel(
        @PathVariable UUID id,
        @AuthenticationPrincipal AuthenticatedUser user
    ) {
        return claimService.cancel(user.id(), id);
    }

    private void enforceRateLimit(String key, int maxRequests, long windowSeconds) {
        OptionalLong retryAfter = rateLimitService.tryConsume(key, maxRequests, windowSeconds);
        if (retryAfter.isPresent()) {
            throw new RateLimitExceededException(retryAfter.getAsLong());
        }
    }
}
