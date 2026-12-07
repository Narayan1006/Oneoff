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
import java.awt.BasicStroke;
import java.awt.Color;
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
 * E2E profile seeder with realistic demo components and warm cream/yellow editorial UI mockups.
 * Normal rate limits and security remain active. Refuses to start unless E2E_ENABLED=true.
 */
@org.springframework.stereotype.Component
@Profile("e2e")
public class E2ESeedConfig implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(E2ESeedConfig.class);

    private static final Color CREAM = new Color(0xFF, 0xFD, 0xF6);
    private static final Color WHITE = new Color(0xFF, 0xFF, 0xFF);
    private static final Color YELLOW_TINT = new Color(0xFF, 0xF1, 0xB8);
    private static final Color YELLOW_PRIMARY = new Color(0xFF, 0xD8, 0x4D);
    private static final Color YELLOW_DETAIL = new Color(0xF2, 0xB7, 0x05);
    private static final Color INK = new Color(0x1C, 0x1A, 0x14);
    private static final Color MUTED = new Color(0x68, 0x63, 0x54);
    private static final Color HAIRLINE = new Color(0xE5, 0xE2, 0xD8);

    private record SeedItem(
        String title,
        String description,
        ComponentCategory category,
        String[] tags,
        ComponentStatus status,
        long dropOffsetSeconds,
        String mockupKind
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
            new SeedItem("Split hero with proof strip", "Editorial hero pairing generous whitespace with a 3-column proof strip and single yellow CTA.", ComponentCategory.hero, new String[]{"hero", "editorial", "proof"}, ComponentStatus.AVAILABLE, -300, "hero"),
            new SeedItem("Quiet navbar", "Single-row top navigation with hairline divider, mobile sheet menu, and keyboard focus trap.", ComponentCategory.navbar, new String[]{"navigation", "a11y", "sheet"}, ComponentStatus.AVAILABLE, -240, "navbar"),
            new SeedItem("Three-tier pricing card", "Clear SaaS pricing comparison with highlighted recommended tier and tabular numerals.", ComponentCategory.card, new String[]{"pricing", "tabular", "saas"}, ComponentStatus.AVAILABLE, -180, "pricing"),
            new SeedItem("Onboarding step form", "Calm multi-field form with visible labels above inputs and accessible error summary.", ComponentCategory.form, new String[]{"form", "validation", "aria"}, ComponentStatus.AVAILABLE, -120, "form"),
            new SeedItem("Footer with newsletter", "Four-column editorial footer with hairline border and compact email signup.", ComponentCategory.footer, new String[]{"footer", "newsletter", "grid"}, ComponentStatus.AVAILABLE, -60, "footer"),
            new SeedItem("Command palette sheet", "Keyboard-first search overlay with instant filtering and Esc-to-close focus return.", ComponentCategory.other, new String[]{"command", "modal", "keyboard"}, ComponentStatus.UPCOMING, 300, "testimonial"),
            new SeedItem("Bento feature grid", "Asymmetric feature layout using hairline borders and warm cream surfaces.", ComponentCategory.card, new String[]{"bento", "grid", "landing"}, ComponentStatus.UPCOMING, 720, "pricing"),
            new SeedItem("Floating action dock", "Compact bottom pill dock with reduced-motion support and crisp focus states.", ComponentCategory.navbar, new String[]{"dock", "toolbar", "motion"}, ComponentStatus.UPCOMING, 1500, "navbar"),
            new SeedItem("Checkout summary card", "Itemized order summary with tabular totals and clear promo code input.", ComponentCategory.form, new String[]{"checkout", "commerce", "form"}, ComponentStatus.UPCOMING, 2700, "form"),
            new SeedItem("Changelog timeline block", "Chronological release feed with semantic time tags and minimal version pills.", ComponentCategory.other, new String[]{"changelog", "timeline", "docs"}, ComponentStatus.ACQUIRED, -3600, "testimonial"),
            new SeedItem("Customer testimonial strip", "Balanced quote cards with serif italic pull quotes and high-contrast ink.", ComponentCategory.card, new String[]{"social-proof", "quotes", "card"}, ComponentStatus.ACQUIRED, -7200, "testimonial"),
            new SeedItem("Developer API hero", "Editorial hero with copyable curl block and clean SDK tab switcher.", ComponentCategory.hero, new String[]{"developer", "api", "hero"}, ComponentStatus.ACQUIRED, -10800, "hero")
        );

        for (SeedItem item : items) {
            byte[] mockupPng = drawEditorialMockup(item.mockupKind(), item.title());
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
        log.info("E2E profile seeded {} editorial demo components and demo_owner", items.size());
    }

    private byte[] drawEditorialMockup(String kind, String title) throws IOException {
        BufferedImage img = new BufferedImage(800, 600, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = img.createGraphics();
        g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);

        g.setColor(CREAM);
        g.fillRect(0, 0, 800, 600);
        g.setStroke(new BasicStroke(2f));

        switch (kind) {
            case "navbar" -> {
                g.setColor(WHITE);
                g.fillRoundRect(60, 120, 680, 76, 16, 16);
                g.setColor(HAIRLINE);
                g.drawRoundRect(60, 120, 680, 76, 16, 16);
                g.setColor(INK);
                g.fillRoundRect(92, 148, 84, 20, 6, 6);
                g.setColor(MUTED);
                g.fillRoundRect(340, 152, 56, 12, 6, 6);
                g.fillRoundRect(416, 152, 56, 12, 6, 6);
                g.fillRoundRect(492, 152, 56, 12, 6, 6);
                g.setColor(YELLOW_PRIMARY);
                g.fillRoundRect(604, 138, 108, 40, 40, 40);
                g.setColor(YELLOW_TINT);
                g.fillRoundRect(60, 236, 680, 240, 20, 20);
            }
            case "hero" -> {
                g.setColor(YELLOW_TINT);
                g.fillRoundRect(70, 96, 150, 28, 28, 28);
                g.setColor(INK);
                g.fillRoundRect(70, 148, 360, 38, 8, 8);
                g.fillRoundRect(70, 200, 280, 38, 8, 8);
                g.setColor(MUTED);
                g.fillRoundRect(70, 260, 320, 16, 6, 6);
                g.fillRoundRect(70, 288, 260, 16, 6, 6);
                g.setColor(YELLOW_PRIMARY);
                g.fillRoundRect(70, 336, 156, 44, 44, 44);
                g.setColor(WHITE);
                g.fillRoundRect(464, 96, 266, 300, 20, 20);
                g.setColor(HAIRLINE);
                g.drawRoundRect(464, 96, 266, 300, 20, 20);
                g.setColor(YELLOW_DETAIL);
                g.fillOval(565, 205, 64, 64);
                g.setColor(HAIRLINE);
                g.drawLine(70, 434, 730, 434);
                g.setColor(WHITE);
                g.fillRoundRect(70, 462, 200, 64, 12, 12);
                g.fillRoundRect(300, 462, 200, 64, 12, 12);
                g.fillRoundRect(530, 462, 200, 64, 12, 12);
            }
            case "pricing" -> {
                for (int i = 0; i < 3; i++) {
                    int x = 70 + i * 228;
                    g.setColor(i == 1 ? YELLOW_TINT : WHITE);
                    g.fillRoundRect(x, 108, 204, 384, 20, 20);
                    g.setColor(i == 1 ? YELLOW_DETAIL : HAIRLINE);
                    g.drawRoundRect(x, 108, 204, 384, 20, 20);
                    g.setColor(INK);
                    g.fillRoundRect(x + 24, 140, 92, 18, 6, 6);
                    g.fillRoundRect(x + 24, 182, 76, 34, 8, 8);
                    g.setColor(MUTED);
                    g.fillRoundRect(x + 24, 248, 148, 12, 6, 6);
                    g.fillRoundRect(x + 24, 276, 132, 12, 6, 6);
                    g.fillRoundRect(x + 24, 304, 140, 12, 6, 6);
                    g.setColor(i == 1 ? YELLOW_PRIMARY : CREAM);
                    g.fillRoundRect(x + 24, 420, 156, 40, 40, 40);
                }
            }
            case "form" -> {
                g.setColor(WHITE);
                g.fillRoundRect(180, 84, 440, 432, 20, 20);
                g.setColor(HAIRLINE);
                g.drawRoundRect(180, 84, 440, 432, 20, 20);
                g.setColor(INK);
                g.fillRoundRect(220, 124, 190, 24, 6, 6);
                for (int i = 0; i < 3; i++) {
                    int y = 180 + i * 80;
                    g.setColor(MUTED);
                    g.fillRoundRect(220, y, 90, 12, 4, 4);
                    g.setColor(CREAM);
                    g.fillRoundRect(220, y + 20, 360, 40, 12, 12);
                    g.setColor(i == 1 ? YELLOW_DETAIL : HAIRLINE);
                    g.drawRoundRect(220, y + 20, 360, 40, 12, 12);
                }
                g.setColor(YELLOW_PRIMARY);
                g.fillRoundRect(220, 436, 360, 44, 44, 44);
            }
            case "footer" -> {
                g.setColor(WHITE);
                g.fillRoundRect(60, 180, 680, 300, 20, 20);
                g.setColor(HAIRLINE);
                g.drawRoundRect(60, 180, 680, 300, 20, 20);
                g.setColor(INK);
                g.fillRoundRect(96, 224, 100, 20, 6, 6);
                g.setColor(YELLOW_TINT);
                g.fillRoundRect(96, 266, 200, 38, 12, 12);
                g.setColor(YELLOW_PRIMARY);
                g.fillRoundRect(96, 318, 110, 34, 34, 34);
                for (int col = 0; col < 3; col++) {
                    int x = 360 + col * 120;
                    g.setColor(INK);
                    g.fillRoundRect(x, 224, 70, 14, 4, 4);
                    g.setColor(MUTED);
                    g.fillRoundRect(x, 256, 84, 10, 4, 4);
                    g.fillRoundRect(x, 280, 72, 10, 4, 4);
                    g.fillRoundRect(x, 304, 80, 10, 4, 4);
                }
            }
            default -> {
                // testimonial / editorial card
                for (int i = 0; i < 2; i++) {
                    int x = 80 + i * 336;
                    g.setColor(WHITE);
                    g.fillRoundRect(x, 130, 304, 340, 20, 20);
                    g.setColor(HAIRLINE);
                    g.drawRoundRect(x, 130, 304, 340, 20, 20);
                    g.setColor(YELLOW_PRIMARY);
                    g.fillOval(x + 28, 164, 40, 40);
                    g.setColor(INK);
                    g.fillRoundRect(x + 28, 232, 236, 16, 6, 6);
                    g.fillRoundRect(x + 28, 262, 210, 16, 6, 6);
                    g.setColor(MUTED);
                    g.fillRoundRect(x + 28, 292, 180, 14, 6, 6);
                    g.setColor(YELLOW_TINT);
                    g.fillRoundRect(x + 28, 392, 120, 28, 28, 28);
                }
            }
        }

        g.setColor(MUTED);
        g.drawString(title, 60, 565);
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
