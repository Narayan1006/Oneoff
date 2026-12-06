package com.oneoff.security;

import jakarta.servlet.http.HttpServletRequest;
import java.util.Arrays;
import java.util.Set;
import java.util.stream.Collectors;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * Resolves the client IP address from an incoming HTTP request.
 * Only trusts {@code X-Forwarded-For} when the direct peer ({@code request.getRemoteAddr()})
 * is in the configured {@code oneoff.security.trusted-proxies} allowlist.
 */
@Component
public class ClientIpResolver {

    private final Set<String> trustedProxies;

    public ClientIpResolver(@Value("${oneoff.security.trusted-proxies:}") String trustedProxiesCsv) {
        this.trustedProxies = Arrays.stream((trustedProxiesCsv == null ? "" : trustedProxiesCsv).split(","))
            .map(String::trim)
            .filter(s -> !s.isEmpty())
            .collect(Collectors.toUnmodifiableSet());
    }

    public String resolve(HttpServletRequest request) {
        String remoteAddr = request.getRemoteAddr();
        if (remoteAddr != null && trustedProxies.contains(remoteAddr)) {
            String forwarded = request.getHeader("X-Forwarded-For");
            if (forwarded != null && !forwarded.isBlank()) {
                return forwarded.split(",")[0].trim();
            }
        }
        return remoteAddr != null ? remoteAddr : "unknown";
    }
}
