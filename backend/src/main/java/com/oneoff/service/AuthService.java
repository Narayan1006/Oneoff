package com.oneoff.service;

import com.oneoff.domain.RefreshToken;
import com.oneoff.domain.Role;
import com.oneoff.domain.User;
import com.oneoff.repository.RefreshTokenRepository;
import com.oneoff.repository.UserRepository;
import com.oneoff.security.JwtService;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.JwtException;
import java.time.Clock;
import java.time.Instant;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AuthService {

    private static final Logger log = LoggerFactory.getLogger(AuthService.class);

    public static class DuplicateResourceException extends RuntimeException {
        public DuplicateResourceException(String message) { super(message); }
    }

    public static class UnauthorizedException extends RuntimeException {
        public UnauthorizedException(String message) { super(message); }
    }

    public record TokenPair(String accessToken, String refreshToken, long expiresInSeconds) {}

    private final UserRepository userRepository;
    private final RefreshTokenRepository refreshTokenRepository;
    private final PasswordEncoder passwordEncoder;
    private final JwtService jwtService;
    private final Clock clock;

    public AuthService(
        UserRepository userRepository,
        RefreshTokenRepository refreshTokenRepository,
        PasswordEncoder passwordEncoder,
        JwtService jwtService,
        Clock clock
    ) {
        this.userRepository = userRepository;
        this.refreshTokenRepository = refreshTokenRepository;
        this.passwordEncoder = passwordEncoder;
        this.jwtService = jwtService;
        this.clock = clock;
    }

    @Transactional
    public User register(String email, String handle, String password) {
        String normalizedEmail = email.trim().toLowerCase();
        String normalizedHandle = handle.trim();
        if (userRepository.existsByEmailIgnoreCase(normalizedEmail)) {
            throw new DuplicateResourceException("Email is already registered.");
        }
        if (userRepository.existsByHandleIgnoreCase(normalizedHandle)) {
            throw new DuplicateResourceException("Handle is already taken.");
        }
        // Role is always MEMBER on public registration; any client-supplied role is ignored.
        User user = new User(
            UUID.randomUUID(),
            normalizedEmail,
            normalizedHandle,
            passwordEncoder.encode(password),
            Role.MEMBER,
            clock.instant()
        );
        return userRepository.save(user);
    }

    @Transactional
    public TokenPair issueTokenPairForUser(User user) {
        return issueTokenPair(user, UUID.randomUUID());
    }

    @Transactional
    public TokenPair login(String email, String password) {
        User user = userRepository.findByEmailIgnoreCase(email.trim())
            .orElseThrow(() -> new UnauthorizedException("Invalid credentials."));
        if (!passwordEncoder.matches(password, user.getPasswordHash())) {
            throw new UnauthorizedException("Invalid credentials.");
        }
        return issueTokenPair(user, UUID.randomUUID());
    }

    @Transactional(noRollbackFor = UnauthorizedException.class)
    public TokenPair refresh(String rawRefreshToken) {
        Claims claims;
        try {
            claims = jwtService.parseAndValidate(rawRefreshToken);
        } catch (JwtException | IllegalArgumentException ex) {
            throw new UnauthorizedException("Invalid refresh token.");
        }
        if (!JwtService.TYPE_REFRESH.equals(claims.get(JwtService.CLAIM_TYPE, String.class))) {
            throw new UnauthorizedException("Invalid token type.");
        }

        String tokenHash = jwtService.hashToken(rawRefreshToken);
        RefreshToken stored = refreshTokenRepository.findByTokenHash(tokenHash)
            .orElseThrow(() -> new UnauthorizedException("Refresh token not found."));

        if (stored.isRevoked()) {
            // Reuse of an already-rotated/revoked refresh token: revoke all active tokens for this user.
            refreshTokenRepository.revokeAllActiveForUser(stored.getUserId());
            log.warn("Refresh token reuse detected; revoked all refresh tokens for userId={}", stored.getUserId());
            throw new UnauthorizedException("Refresh token has been revoked.");
        }
        if (stored.getExpiresAt().isBefore(clock.instant())) {
            stored.revoke(null);
            refreshTokenRepository.save(stored);
            throw new UnauthorizedException("Refresh token expired.");
        }

        User user = userRepository.findById(stored.getUserId())
            .orElseThrow(() -> new UnauthorizedException("User not found."));

        TokenPair nextPair = issueTokenPair(user, stored.getFamilyId());
        stored.revoke(jwtService.hashToken(nextPair.refreshToken()));
        refreshTokenRepository.save(stored);
        return nextPair;
    }

    @Transactional
    public void logout(UUID authenticatedUserId, String rawRefreshToken) {
        if (rawRefreshToken != null && !rawRefreshToken.isBlank()) {
            String tokenHash = jwtService.hashToken(rawRefreshToken);
            refreshTokenRepository.findByTokenHash(tokenHash).ifPresent(rt -> {
                if (rt.getUserId().equals(authenticatedUserId)) {
                    rt.revoke(null);
                    refreshTokenRepository.save(rt);
                }
            });
            return;
        }
        refreshTokenRepository.revokeAllActiveForUser(authenticatedUserId);
    }

    @Transactional
    public void logoutByRefreshToken(String rawRefreshToken) {
        if (rawRefreshToken == null || rawRefreshToken.isBlank()) {
            return;
        }
        String tokenHash = jwtService.hashToken(rawRefreshToken);
        refreshTokenRepository.findByTokenHash(tokenHash).ifPresent(rt -> {
            rt.revoke(null);
            refreshTokenRepository.save(rt);
        });
    }

    private TokenPair issueTokenPair(User user, UUID familyId) {
        String accessToken = jwtService.generateAccessToken(user);
        String refreshToken = jwtService.generateRefreshToken(user);
        Instant now = clock.instant();
        RefreshToken entity = new RefreshToken(
            UUID.randomUUID(),
            user.getId(),
            jwtService.hashToken(refreshToken),
            familyId,
            now.plusSeconds(jwtService.getRefreshTtlSeconds()),
            now
        );
        refreshTokenRepository.save(entity);
        return new TokenPair(accessToken, refreshToken, jwtService.getAccessTtlSeconds());
    }
}
