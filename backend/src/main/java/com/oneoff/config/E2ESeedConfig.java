package com.oneoff.config;

import com.oneoff.domain.Claim;
import com.oneoff.domain.Component;
import com.oneoff.domain.ComponentCategory;
import com.oneoff.domain.ComponentStatus;
import com.oneoff.domain.Role;
import com.oneoff.domain.User;
import com.oneoff.repository.ClaimRepository;
import com.oneoff.repository.ComponentRepository;
import com.oneoff.repository.UserRepository;
import com.oneoff.storage.ImagePreviewProcessor;
import com.oneoff.storage.StorageService;
import jakarta.annotation.PostConstruct;
import java.awt.Color;
import java.awt.GradientPaint;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Clock;
import java.time.Instant;
import java.util.HexFormat;
import java.util.List;
import java.util.UUID;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import javax.imageio.ImageIO;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.context.annotation.Profile;
import org.springframework.security.crypto.password.PasswordEncoder;

/**
 * E2E profile seeder with realistic demo components and programmatic UI mockup previews.
 * Normal rate limits and security remain active. Refuses to start unless E2E_ENABLED=true.
 */
@org.springframework.stereotype.Component
@Profile("e2e")
public class E2ESeedConfig implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(E2ESeedConfig.class);

    private record SeedItem(
        String title,
        String description,
        ComponentCategory category,
        String[] tags,
        ComponentStatus status,
        long dropOffsetSeconds,
        Color startColor,
        Color endColor
    ) {}

    private final boolean e2eEnabled;
    private final UserRepository userRepository;
    private final ComponentRepository componentRepository;
    private final ClaimRepository claimRepository;
    private final StorageService storageService;
    private final ImagePreviewProcessor imagePreviewProcessor;
    private final PasswordEncoder passwordEncoder;
    private final Clock clock;

    public E2ESeedConfig(
        @Value("${oneoff.e2e.enabled:false}") boolean e2eEnabled,
        UserRepository userRepository,
        ComponentRepository componentRepository,
        ClaimRepository claimRepository,
        StorageService storageService,
        ImagePreviewProcessor imagePreviewProcessor,
        PasswordEncoder passwordEncoder,
        Clock clock
    ) {
        this.e2eEnabled = e2eEnabled;
        this.userRepository = userRepository;
        this.componentRepository = componentRepository;
        this.claimRepository = claimRepository;
        this.storageService = storageService;
        this.imagePreviewProcessor = imagePreviewProcessor;
        this.passwordEncoder = passwordEncoder;
        this.clock = clock;
    }

    @PostConstruct
    public void verifyExplicitOptIn() {
        if (!e2eEnabled) {
            throw new IllegalStateException("e2e profile requires E2E_ENABLED=true.");
        }
    }

    @Override
    public void run(ApplicationArguments args) throws Exception {
        if (componentRepository.count() > 0) {
            return;
        }
        Instant now = clock.instant();
        User demoOwner = userRepository.findByEmailIgnoreCase("demo_owner@oneoff.local")
            .orElseGet(() -> userRepository.save(new User(
                UUID.randomUUID(),
                "demo_owner@oneoff.local",
                "demo_owner",
                passwordEncoder.encode("DemoOwnerPass123!"),
                Role.MEMBER,
                now
            )));

        List<SeedItem> items = List.of(
            new SeedItem("Glassmorphic Pricing Card", "Three-tier SaaS pricing card with subtle backdrop blur and accessible toggle.", ComponentCategory.card, new String[]{"pricing", "glass", "saas"}, ComponentStatus.AVAILABLE, -300, new Color(24, 24, 27), new Color(63, 63, 70)),
            new SeedItem("Sticky Blur Navbar", "Responsive top navigation bar with keyboard skip link and mobile drawer.", ComponentCategory.navbar, new String[]{"navigation", "sticky", "a11y"}, ComponentStatus.AVAILABLE, -240, new Color(15, 23, 42), new Color(51, 65, 85)),
            new SeedItem("Split Hero with Metric Strip", "Editorial hero layout pairing bold typography with a 3-column KPI strip.", ComponentCategory.hero, new String[]{"hero", "editorial", "kpi"}, ComponentStatus.AVAILABLE, -180, new Color(30, 41, 59), new Color(71, 85, 105)),
            new SeedItem("Accessible Multi-Step Form", "Validation-ready onboarding form with inline error summaries and focus ring.", ComponentCategory.form, new String[]{"form", "validation", "aria"}, ComponentStatus.AVAILABLE, -120, new Color(20, 83, 45), new Color(22, 101, 52)),
            new SeedItem("Minimal Editorial Footer", "Clean 4-column footer with newsletter signup and semantic landmarks.", ComponentCategory.footer, new String[]{"footer", "minimal", "grid"}, ComponentStatus.AVAILABLE, -60, new Color(39, 39, 42), new Color(82, 82, 91)),
            new SeedItem("Command Palette Modal", "Keyboard-first Cmd+K search overlay with instant filtering.", ComponentCategory.other, new String[]{"command", "modal", "keyboard"}, ComponentStatus.UPCOMING, 300, new Color(49, 46, 129), new Color(67, 56, 202)),
            new SeedItem("Bento Feature Grid", "Asymmetric 5-card bento grid showcasing product highlights.", ComponentCategory.card, new String[]{"bento", "grid", "landing"}, ComponentStatus.UPCOMING, 720, new Color(88, 28, 135), new Color(126, 34, 206)),
            new SeedItem("Floating Action Dock", "Compact bottom dock with reduced-motion support and tooltips.", ComponentCategory.navbar, new String[]{"dock", "toolbar", "motion"}, ComponentStatus.UPCOMING, 1500, new Color(12, 74, 110), new Color(3, 105, 161)),
            new SeedItem("Checkout Summary Card", "Itemized order summary with sticky totals and promo code input.", ComponentCategory.form, new String[]{"checkout", "commerce", "form"}, ComponentStatus.UPCOMING, 2700, new Color(124, 45, 18), new Color(154, 52, 18)),
            new SeedItem("Changelog Timeline Block", "Chronological release feed with semantic time tags and version pills.", ComponentCategory.other, new String[]{"changelog", "timeline", "docs"}, ComponentStatus.ACQUIRED, -3600, new Color(17, 24, 39), new Color(55, 65, 81)),
            new SeedItem("Testimonial Masonry Strip", "Balanced quote cards with verified customer avatars and high contrast.", ComponentCategory.card, new String[]{"social-proof", "quotes", "card"}, ComponentStatus.ACQUIRED, -7200, new Color(6, 78, 59), new Color(4, 120, 87)),
            new SeedItem("Developer API Hero", "Dark-surface hero with copyable curl snippet and SDK tabs.", ComponentCategory.hero, new String[]{"developer", "api", "hero"}, ComponentStatus.ACQUIRED, -10800, new Color(69, 10, 10), new Color(127, 29, 29))
        );

        for (SeedItem item : items) {
            byte[] mockupPng = drawMockupPng(item.title(), item.startColor(), item.endColor());
            var processed = imagePreviewProcessor.process(new ByteArrayInputStream(mockupPng));
            String origKey = storageService.savePrivateFile(processed.originalBytes(), processed.originalExtension());
            String previewKey = storageService.savePublicPreview(processed.previewJpegBytes(), ".jpg");
            byte[] zipBytes = buildSampleZip(item.title());
            String zipKey = storageService.savePrivateFile(zipBytes, ".zip");
            String sha256 = sha256Hex(zipBytes);

            Component comp = new Component(
                UUID.randomUUID(),
                item.title(),
                item.description(),
                item.tags(),
                item.category(),
                item.status(),
                now.plusSeconds(item.dropOffsetSeconds()),
                previewKey,
                origKey,
                zipKey,
                sha256,
                demoOwner.getId(),
                now
            );
            if (item.status() == ComponentStatus.ACQUIRED) {
                comp.markAcquired(demoOwner.getId());
            }
            comp = componentRepository.save(comp);

            if (item.status() == ComponentStatus.ACQUIRED) {
                Claim claim = new Claim(UUID.randomUUID(), comp.getId(), demoOwner.getId(), now.plusSeconds(300), now.minusSeconds(60));
                claim.markConfirmed(now.minusSeconds(30));
                claimRepository.save(claim);
            }
        }
        log.info("E2E profile seeded {} realistic demo components and demo_owner", items.size());
    }

    private byte[] drawMockupPng(String title, Color start, Color end) throws IOException {
        BufferedImage img = new BufferedImage(800, 600, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = img.createGraphics();
        g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
        g.setPaint(new GradientPaint(0, 0, start, 800, 600, end));
        g.fillRect(0, 0, 800, 600);

        // Draw abstract UI card wireframe
        g.setColor(new Color(255, 255, 255, 36));
        g.fillRoundRect(80, 90, 640, 420, 24, 24);
        g.setColor(new Color(255, 255, 255, 90));
        g.fillRoundRect(120, 140, 220, 24, 12, 12);
        g.setColor(new Color(255, 255, 255, 50));
        g.fillRoundRect(120, 190, 560, 140, 16, 16);
        g.fillRoundRect(120, 360, 170, 100, 14, 14);
        g.fillRoundRect(315, 360, 170, 100, 14, 14);
        g.fillRoundRect(510, 360, 170, 100, 14, 14);
        g.setColor(Color.WHITE);
        g.drawString(title, 120, 124);
        g.dispose();

        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        ImageIO.write(img, "png", baos);
        return baos.toByteArray();
    }

    private byte[] buildSampleZip(String title) throws IOException {
        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        try (ZipOutputStream zos = new ZipOutputStream(baos)) {
            zos.putNextEntry(new ZipEntry("Component.jsx"));
            zos.write(("export default function Demo() { return <section>" + title + "</section>; }\n")
                .getBytes(StandardCharsets.UTF_8));
            zos.closeEntry();
        }
        return baos.toByteArray();
    }

    private String sha256Hex(byte[] bytes) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }
}
