package com.oneoff.api;

import com.oneoff.config.LoadTestSeedConfig;
import java.io.IOException;
import java.util.Map;
import org.springframework.context.annotation.Profile;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/loadtest")
@Profile("loadtest")
public class LoadTestController {

    private final LoadTestSeedConfig seedConfig;

    public LoadTestController(LoadTestSeedConfig seedConfig) {
        this.seedConfig = seedConfig;
    }

    @PostMapping("/reset")
    @PreAuthorize("hasRole('ADMIN')")
    public Map<String, String> reset() throws IOException {
        seedConfig.seedAll();
        return Map.of("status", "reset-ok");
    }
}
