package com.oneoff.api;

import com.oneoff.security.AuthenticatedUser;
import com.oneoff.service.ClaimService;
import com.oneoff.service.ClaimService.ClaimResponse;
import com.oneoff.service.ClaimService.QuotaResponse;
import java.util.List;
import java.util.UUID;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/me")
public class MeController {

    public record MeResponse(UUID id, String handle, String role) {}

    private final ClaimService claimService;

    public MeController(ClaimService claimService) {
        this.claimService = claimService;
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
}
