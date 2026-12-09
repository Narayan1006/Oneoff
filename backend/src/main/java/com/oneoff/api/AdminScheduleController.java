package com.oneoff.api;

import com.oneoff.api.ComponentController.ComponentPublicResponse;
import com.oneoff.security.AuthenticatedUser;
import com.oneoff.service.ComponentService;
import java.time.Clock;
import java.time.Instant;
import java.util.List;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/admin/schedule")
public class AdminScheduleController {

    private final ComponentService componentService;
    private final Clock clock;

    public AdminScheduleController(ComponentService componentService, Clock clock) {
        this.componentService = componentService;
        this.clock = clock;
    }

    @GetMapping
    @PreAuthorize("hasRole('ADMIN')")
    public List<ComponentPublicResponse> getSchedule() {
        Instant now = clock.instant();
        return componentService.getUpcomingSchedule().stream()
            .map(c -> ComponentPublicResponse.fromAdmin(c, now))
            .toList();
    }

    @PostMapping("/auto-assign")
    @PreAuthorize("hasRole('ADMIN')")
    public List<ComponentPublicResponse> autoAssign(@AuthenticationPrincipal AuthenticatedUser admin) {
        Instant now = clock.instant();
        return componentService.autoAssignSchedule(admin.id(), admin.username()).stream()
            .map(c -> ComponentPublicResponse.fromAdmin(c, now))
            .toList();
    }
}
