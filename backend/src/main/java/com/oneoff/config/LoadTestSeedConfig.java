package com.oneoff.config;

import com.oneoff.domain.Component;
import com.oneoff.domain.ComponentCategory;
import com.oneoff.domain.ComponentStatus;
import com.oneoff.domain.Role;
import com.oneoff.domain.User;
import com.oneoff.repository.ClaimRepository;
import com.oneoff.repository.ComponentRepository;
import com.oneoff.repository.IdempotencyKeyRepository;
import com.oneoff.repository.UserRepository;
import com.oneoff.security.JwtService;
import com.oneoff.storage.StorageService;
import jakarta.annotation.PostConstruct;
import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import javax.imageio.ImageIO;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.context.annotation.Profile;
import org.springframework.security.crypto.password.PasswordEncoder;

/**
 * TEST-ONLY loadtest profile seeder. Refuses to start unless LOADTEST_ENABLED=true.
 */
@org.springframework.stereotype.Component
@Profile("loadtest")
public class LoadTestSeedConfig implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(LoadTestSeedConfig.class);

    private final boolean loadtestEnabled;
    private final int userCount;
    private final int componentCount;
    private final String userPassword;
    private final UserRepository userRepository;
    private final ComponentRepository componentRepository;
    private final ClaimRepository claimRepository;
    private final IdempotencyKeyRepository idempotencyKeyRepository;
    private final StorageService storageService;
    private final PasswordEncoder passwordEncoder;
    private final JwtService jwtService;
    private final Clock clock;

    public LoadTestSeedConfig(
        @Value("${oneoff.loadtest.enabled:false}") boolean loadtestEnabled,
        @Value("${oneoff.loadtest.user-count:100}") int userCount,
        @Value("${oneoff.loadtest.component-count:25}") int componentCount,
        @Value("${oneoff.loadtest.user-password:LoadTestPassword123!}") String userPassword,
        UserRepository userRepository,
        ComponentRepository componentRepository,
        ClaimRepository claimRepository,
        IdempotencyKeyRepository idempotencyKeyRepository,
        StorageService storageService,
        PasswordEncoder passwordEncoder,
        JwtService jwtService,
        Clock clock
    ) {
        this.loadtestEnabled = loadtestEnabled;
        this.userCount = userCount;
        this.componentCount = componentCount;
        this.userPassword = userPassword;
        this.userRepository = userRepository;
        this.componentRepository = componentRepository;
        this.claimRepository = claimRepository;
        this.idempotencyKeyRepository = idempotencyKeyRepository;
        this.storageService = storageService;
        this.passwordEncoder = passwordEncoder;
        this.jwtService = jwtService;
        this.clock = clock;
    }

    @PostConstruct
    public void verifyExplicitOptIn() {
        if (!loadtestEnabled) {
            throw new IllegalStateException("loadtest profile requires LOADTEST_ENABLED=true.");
        }
    }

    @Override
    public void run(ApplicationArguments args) throws Exception {
        seedAll();
    }

    public void seedAll() throws IOException {
        idempotencyKeyRepository.deleteAll();
        claimRepository.deleteAll();
        componentRepository.deleteAll();

        String encodedPw = passwordEncoder.encode(userPassword);
        Instant now = clock.instant();
        var existingEmails = userRepository.findAll().stream()
            .map(u -> u.getEmail().toLowerCase())
            .collect(java.util.stream.Collectors.toSet());
        List<User> toSave = new ArrayList<>();
        for (int i = 0; i < userCount; i++) {
            String email = "loaduser" + i + "@oneoff.local";
            if (!existingEmails.contains(email)) {
                toSave.add(new User(UUID.randomUUID(), email, "loaduser" + i, encodedPw, Role.MEMBER, now));
            }
        }
        if (!toSave.isEmpty()) {
            userRepository.saveAll(toSave);
        }

        byte[] sampleJpeg = createSampleJpeg();
        saveAvailableBatch(componentCount, sampleJpeg, now);
        log.info("LOADTEST profile seeded {} users and {} AVAILABLE components", userCount, componentCount);
    }

    public List<String> issueMemberTokens(int limit) {
        return userRepository.findAll().stream()
            .filter(u -> u.getRole() == Role.MEMBER && u.getEmail().startsWith("loaduser"))
            .limit(limit)
            .map(jwtService::generateAccessToken)
            .toList();
    }

    public List<UUID> replenishAvailable(int count) throws IOException {
        byte[] sampleJpeg = createSampleJpeg();
        List<Component> saved = saveAvailableBatch(count, sampleJpeg, clock.instant());
        return saved.stream().map(Component::getId).toList();
    }

    private List<Component> saveAvailableBatch(int count, byte[] sampleJpeg, Instant now) throws IOException {
        List<Component> comps = new ArrayList<>();
        ComponentCategory[] cats = ComponentCategory.values();
        for (int i = 0; i < count; i++) {
            String previewKey = storageService.savePublicPreview(sampleJpeg, ".jpg");
            comps.add(new Component(
                UUID.randomUUID(),
                "LoadTest Component " + i,
                "Synthetic load test component " + i,
                new String[] { "loadtest", cats[i % cats.length].name() },
                cats[i % cats.length],
                ComponentStatus.AVAILABLE,
                now.minusSeconds(3600),
                previewKey,
                UUID.randomUUID() + ".png",
                UUID.randomUUID() + ".zip",
                "0".repeat(64),
                null,
                now
            ));
        }
        return componentRepository.saveAll(comps);
    }

    private static byte[] createSampleJpeg() throws IOException {
        BufferedImage img = new BufferedImage(800, 400, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = img.createGraphics();
        g.setColor(new Color(24, 38, 84));
        g.fillRect(0, 0, 800, 400);
        g.setColor(new Color(220, 220, 220));
        g.drawString("ONEOFF LOADTEST PREVIEW", 260, 200);
        g.dispose();
        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        ImageIO.write(img, "jpeg", baos);
        return baos.toByteArray();
    }
}
