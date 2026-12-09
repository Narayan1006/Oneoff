package com.oneoff.service;

import com.oneoff.domain.AdminAuditEvent;
import com.oneoff.domain.Role;
import com.oneoff.domain.User;
import com.oneoff.repository.AdminAuditEventRepository;
import com.oneoff.repository.RefreshTokenRepository;
import com.oneoff.repository.UserRepository;
import java.time.Clock;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Server-side operator actions for promoting/demoting ADMIN accounts and rotating passwords.
 * Revokes all active refresh tokens for the target user and records an audit event.
 */
@Service
public class OperatorService {

    private static final Logger log = LoggerFactory.getLogger(OperatorService.class);

    private final UserRepository userRepository;
    private final RefreshTokenRepository refreshTokenRepository;
    private final AdminAuditEventRepository adminAuditEventRepository;
    private final PasswordEncoder passwordEncoder;
    private final Clock clock;

    public OperatorService(
        UserRepository userRepository,
        RefreshTokenRepository refreshTokenRepository,
        AdminAuditEventRepository adminAuditEventRepository,
        PasswordEncoder passwordEncoder,
        Clock clock
    ) {
        this.userRepository = userRepository;
        this.refreshTokenRepository = refreshTokenRepository;
        this.adminAuditEventRepository = adminAuditEventRepository;
        this.passwordEncoder = passwordEncoder;
        this.clock = clock;
    }

    @Transactional
    public void promoteToAdmin(String email) {
        updateRole(email, Role.ADMIN, AdminAuditEvent.Action.PROMOTE_ADMIN);
    }

    @Transactional
    public void demoteToMember(String email) {
        updateRole(email, Role.MEMBER, AdminAuditEvent.Action.DEMOTE_ADMIN);
    }

    @Transactional
    public void rotatePassword(String email, String newPassword) {
        if (newPassword == null || newPassword.length() < 12) {
            throw new IllegalArgumentException("New password must be at least 12 characters.");
        }
        User user = requireUserByEmail(email);
        user.setPasswordHash(passwordEncoder.encode(newPassword));
        userRepository.save(user);
        refreshTokenRepository.revokeAllActiveForUser(user.getId());
        recordAudit(user, AdminAuditEvent.Action.ROTATE_ADMIN_PASSWORD, "{\"revokedRefreshTokens\":true}");
        log.info("Operator rotated password and revoked active refresh tokens for userId={}", user.getId());
    }

    private void updateRole(String email, Role targetRole, AdminAuditEvent.Action action) {
        User user = requireUserByEmail(email);
        Role previousRole = user.getRole();
        user.setRole(targetRole);
        userRepository.save(user);
        refreshTokenRepository.revokeAllActiveForUser(user.getId());
        recordAudit(
            user,
            action,
            "{\"previousRole\":\"" + previousRole.name() + "\",\"newRole\":\"" + targetRole.name() + "\",\"revokedRefreshTokens\":true}"
        );
        log.info("Operator updated role for userId={} from {} to {} and revoked active refresh tokens", user.getId(), previousRole, targetRole);
    }

    private User requireUserByEmail(String email) {
        if (email == null || email.isBlank()) {
            throw new IllegalArgumentException("Target user email is required.");
        }
        return userRepository.findByEmailIgnoreCase(email.trim().toLowerCase())
            .orElseThrow(() -> new IllegalArgumentException("User not found for supplied email."));
    }

    private void recordAudit(User target, AdminAuditEvent.Action action, String details) {
        adminAuditEventRepository.save(new AdminAuditEvent(
            UUID.randomUUID(),
            target.getId(),
            "operator-cli",
            action,
            null,
            "user:" + target.getId(),
            details,
            clock.instant()
        ));
    }
}
