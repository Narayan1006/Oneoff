package com.oneoff.security;

import com.oneoff.domain.Role;
import java.util.UUID;

public record AuthenticatedUser(
    UUID id,
    String username,
    Role role
) {
    public String handleOrUsername() { return username; }
}
