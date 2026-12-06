package com.oneoff.api;

import static org.assertj.core.api.Assertions.assertThat;

import com.oneoff.security.RateLimitService;
import java.time.Clock;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;

class AuthControllerTest {

    @Test
    void clientIpHonorsXForwardedForOnlyFromTrustedProxy() {
        AuthController controller = new AuthController(
            null,
            new RateLimitService(Clock.systemUTC()),
            10, 60, 5, 60, 5, 60,
            "10.0.0.100"
        );

        MockHttpServletRequest fromTrusted = new MockHttpServletRequest();
        fromTrusted.setRemoteAddr("10.0.0.100");
        fromTrusted.addHeader("X-Forwarded-For", "203.0.113.50, 10.0.0.100");
        assertThat(controller.clientIp(fromTrusted)).isEqualTo("203.0.113.50");

        MockHttpServletRequest fromUntrusted = new MockHttpServletRequest();
        fromUntrusted.setRemoteAddr("198.51.100.9");
        fromUntrusted.addHeader("X-Forwarded-For", "203.0.113.50");
        assertThat(controller.clientIp(fromUntrusted)).isEqualTo("198.51.100.9");
    }
}
