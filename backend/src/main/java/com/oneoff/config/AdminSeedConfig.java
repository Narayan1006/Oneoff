package com.oneoff.config;

import com.oneoff.domain.Role;
import com.oneoff.domain.User;
import com.oneoff.repository.UserRepository;
import java.time.Clock;
import java.time.Instant;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;

@Component
public class AdminSeedConfig implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(AdminSeedConfig.class);

    private final UserRepository userRepository;
    private final PasswordEncoder passwordEncoder;
    private final Clock clock;
    private final boolean enabled;
    private final String adminEmail;
    private final String adminUsername;
    private final String adminPassword;

    public AdminSeedConfig(
        UserRepository userRepository,
        PasswordEncoder passwordEncoder,
        Clock clock,
        @Value("${oneoff.admin.seed.enabled:true}") boolean enabled,
        @Value("${oneoff.admin.seed.email:admin@oneoff.local}") String adminEmail,
        @Value("${oneoff.admin.seed.username:admin}") String adminUsername,
        @Value("${oneoff.admin.seed.password:}") String adminPassword
    ) {
        this.userRepository = userRepository;
        this.passwordEncoder = passwordEncoder;
        this.clock = clock;
        this.enabled = enabled;
        this.adminEmail = adminEmail;
        this.adminUsername = adminUsername;
        this.adminPassword = adminPassword;
    }

    @Override
    public void run(ApplicationArguments args) {
        if (!enabled) {
            return;
        }
        if (userRepository.existsByEmailIgnoreCase(adminEmail)) {
            return;
        }
        User admin = new User(
            UUID.randomUUID(),
            adminEmail.toLowerCase(),
            adminUsername,
            passwordEncoder.encode(adminPassword),
            Role.ADMIN,
            clock.instant()
        );
        userRepository.save(admin);
        log.info("Seeded initial ADMIN account username={}", adminUsername);
    }
}
