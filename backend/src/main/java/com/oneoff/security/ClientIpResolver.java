package com.oneoff.security;

import jakarta.servlet.http.HttpServletRequest;
import java.net.InetAddress;
import java.net.UnknownHostException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * Resolves the client IP address from an incoming HTTP request.
 * Only trusts {@code X-Forwarded-For} when the direct peer ({@code request.getRemoteAddr()})
 * matches an exact IP or CIDR range in {@code oneoff.security.trusted-proxies}.
 */
@Component
public class ClientIpResolver {

    private final List<IpMatcher> trustedProxies;

    public ClientIpResolver(@Value("${oneoff.security.trusted-proxies:}") String trustedProxiesCsv) {
        List<IpMatcher> matchers = new ArrayList<>();
        for (String token : Arrays.stream((trustedProxiesCsv == null ? "" : trustedProxiesCsv).split(","))
            .map(String::trim)
            .filter(s -> !s.isEmpty())
            .toList()) {
            matchers.add(IpMatcher.parse(token));
        }
        this.trustedProxies = List.copyOf(matchers);
    }

    public String resolve(HttpServletRequest request) {
        String remoteAddr = request.getRemoteAddr();
        if (remoteAddr != null && isTrustedProxy(remoteAddr)) {
            String forwarded = request.getHeader("X-Forwarded-For");
            if (forwarded != null && !forwarded.isBlank()) {
                return forwarded.split(",")[0].trim();
            }
        }
        return remoteAddr != null ? remoteAddr : "unknown";
    }

    private boolean isTrustedProxy(String remoteAddr) {
        for (IpMatcher matcher : trustedProxies) {
            if (matcher.matches(remoteAddr)) {
                return true;
            }
        }
        return false;
    }

    private static final class IpMatcher {
        private final byte[] networkBytes;
        private final int prefixLength;
        private final String literal;

        private IpMatcher(byte[] networkBytes, int prefixLength, String literal) {
            this.networkBytes = networkBytes;
            this.prefixLength = prefixLength;
            this.literal = literal;
        }

        static IpMatcher parse(String spec) {
            int slash = spec.indexOf('/');
            if (slash < 0) {
                try {
                    byte[] addr = InetAddress.getByName(spec).getAddress();
                    return new IpMatcher(addr, addr.length * 8, spec);
                } catch (UnknownHostException ex) {
                    return new IpMatcher(null, -1, spec);
                }
            }
            String ipPart = spec.substring(0, slash);
            int prefix = Integer.parseInt(spec.substring(slash + 1));
            try {
                byte[] addr = InetAddress.getByName(ipPart).getAddress();
                return new IpMatcher(addr, prefix, spec);
            } catch (UnknownHostException ex) {
                return new IpMatcher(null, -1, spec);
            }
        }

        boolean matches(String candidate) {
            if (networkBytes == null) {
                return literal.equals(candidate);
            }
            try {
                byte[] target = InetAddress.getByName(candidate).getAddress();
                if (target.length != networkBytes.length) {
                    return false;
                }
                int fullBytes = prefixLength / 8;
                int remBits = prefixLength % 8;
                for (int i = 0; i < fullBytes; i++) {
                    if (target[i] != networkBytes[i]) {
                        return false;
                    }
                }
                if (remBits > 0) {
                    int mask = 0xFF << (8 - remBits);
                    return (target[fullBytes] & mask) == (networkBytes[fullBytes] & mask);
                }
                return true;
            } catch (UnknownHostException ex) {
                return false;
            }
        }
    }
}
