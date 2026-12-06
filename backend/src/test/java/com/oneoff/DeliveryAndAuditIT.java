package com.oneoff;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.asyncDispatch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.oneoff.domain.Claim;
import com.oneoff.domain.ClaimState;
import com.oneoff.domain.Component;
import com.oneoff.domain.ComponentCategory;
import com.oneoff.domain.ComponentStatus;
import com.oneoff.domain.Delivery;
import com.oneoff.domain.Download;
import com.oneoff.domain.Role;
import com.oneoff.domain.User;
import com.oneoff.repository.ClaimRepository;
import com.oneoff.repository.ComponentRepository;
import com.oneoff.repository.DeliveryRepository;
import com.oneoff.repository.DownloadRepository;
import com.oneoff.repository.UserRepository;
import com.oneoff.security.JwtService;
import com.oneoff.storage.StorageService;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.HttpHeaders;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

@SpringBootTest
@AutoConfigureMockMvc
@ExtendWith(OutputCaptureExtension.class)
class DeliveryAndAuditIT extends AbstractIntegrationTest {

    @Autowired private MockMvc mockMvc;
    @Autowired private UserRepository userRepository;
    @Autowired private ComponentRepository componentRepository;
    @Autowired private ClaimRepository claimRepository;
    @Autowired private DeliveryRepository deliveryRepository;
    @Autowired private DownloadRepository downloadRepository;
    @Autowired private StorageService storageService;
    @Autowired private JwtService jwtService;

    private User owner;
    private User otherMember;
    private User admin;
    private String ownerToken;
    private String otherMemberToken;
    private String adminToken;

    @BeforeEach
    void setUp() {
        downloadRepository.deleteAllInBatch();
        deliveryRepository.deleteAllInBatch();
        claimRepository.deleteAllInBatch();
        componentRepository.deleteAllInBatch();
        userRepository.deleteAllInBatch();

        Instant now = Instant.now();
        owner = userRepository.save(new User(
            UUID.randomUUID(), "owner@example.com", "owner_one", "hash", Role.MEMBER, now
        ));
        otherMember = userRepository.save(new User(
            UUID.randomUUID(), "other@example.com", "other_two", "hash", Role.MEMBER, now
        ));
        admin = userRepository.save(new User(
            UUID.randomUUID(), "admin@example.com", "admin_user", "hash", Role.ADMIN, now
        ));
        ownerToken = jwtService.generateAccessToken(owner);
        otherMemberToken = jwtService.generateAccessToken(otherMember);
        adminToken = jwtService.generateAccessToken(admin);
    }

    @Test
    void ownerDownloadsValidZipWithHeadersNoJsonStampedUseClientPreservedLicenseAddedAndSha256Stored() throws Exception {
        byte[] packageJsonBytes = "{\n  \"name\": \"glass-card\"\n}\n".getBytes(StandardCharsets.UTF_8);
        byte[] jsxBytes = "\"use client\";\r\nexport default function Card() { return <div/>; }\r\n".getBytes(StandardCharsets.UTF_8);
        byte[] cssBytes = ".card {\n  color: red;\n}\n".getBytes(StandardCharsets.UTF_8);
        byte[] mdBytes = "# Glass Card\nUsage docs.\n".getBytes(StandardCharsets.UTF_8);
        byte[] txtBytes = "Hello world\n".getBytes(StandardCharsets.UTF_8);

        byte[] sourceZip = buildZip(Map.of(
            "Component.jsx", jsxBytes,
            "styles.css", cssBytes,
            "package.json", packageJsonBytes,
            "README.md", mdBytes,
            "notes.txt", txtBytes
        ));
        Component comp = createAcquiredComponent("Glass Card", owner, sourceZip);

        // Before download: /api/me/components shows downloadCount=0, licenseId=null, no file paths
        mockMvc.perform(get("/api/me/components")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.length()").value(1))
            .andExpect(jsonPath("$[0].id").value(comp.getId().toString()))
            .andExpect(jsonPath("$[0].version").value(1))
            .andExpect(jsonPath("$[0].downloadCount").value(0))
            .andExpect(jsonPath("$[0].licenseId").doesNotExist());

        MvcResult dlResult = performDownload(get("/api/me/components/" + comp.getId() + "/download")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
                .header(HttpHeaders.USER_AGENT, "OneOffTestAgent/1.0"));
        assertThat(dlResult.getResponse().getStatus()).isEqualTo(200);
        assertThat(dlResult.getResponse().getHeader(HttpHeaders.CONTENT_TYPE)).isEqualTo("application/zip");
        assertThat(dlResult.getResponse().getHeader(HttpHeaders.CACHE_CONTROL)).isEqualTo("no-store");
        assertThat(dlResult.getResponse().getHeader("X-Content-Type-Options")).isEqualTo("nosniff");
        assertThat(dlResult.getResponse().getHeader(HttpHeaders.CONTENT_DISPOSITION))
            .isEqualTo("attachment; filename=\"glass-card.zip\"");

        byte[] deliveredBytes = dlResult.getResponse().getContentAsByteArray();
        assertThat(dlResult.getResponse().getContentLengthLong()).isEqualTo(deliveredBytes.length);

        Delivery delivery = deliveryRepository.findByComponentId(comp.getId()).orElseThrow();
        String actualSha = sha256Hex(deliveredBytes);
        assertThat(delivery.getSha256()).isEqualTo(actualSha);
        assertThat(delivery.getFilePath()).isNotEqualTo(comp.getSourceZipPath());

        Map<String, byte[]> entries = readZipEntries(deliveredBytes);
        assertThat(entries).containsKeys("Component.jsx", "styles.css", "package.json", "README.md", "notes.txt", "LICENSE.txt");

        String jsxOut = new String(entries.get("Component.jsx"), StandardCharsets.UTF_8);
        assertThat(jsxOut).startsWith("/* OneOff License | componentId: " + comp.getId() + " | licenseId: " + delivery.getLicenseId() + " | owner: @owner_one | issued: ");
        assertThat(jsxOut).contains(" */\r\n\"use client\";\r\n");

        String cssOut = new String(entries.get("styles.css"), StandardCharsets.UTF_8);
        assertThat(cssOut).startsWith("/* OneOff License |");
        assertThat(cssOut).contains(" */\n.card {\n");

        String mdOut = new String(entries.get("README.md"), StandardCharsets.UTF_8);
        assertThat(mdOut).startsWith("<!-- OneOff License |");

        String txtOut = new String(entries.get("notes.txt"), StandardCharsets.UTF_8);
        assertThat(txtOut).startsWith("OneOff License |");

        // .json must remain byte-for-byte untouched
        assertThat(entries.get("package.json")).isEqualTo(packageJsonBytes);

        String licenseTxt = new String(entries.get("LICENSE.txt"), StandardCharsets.UTF_8);
        assertThat(licenseTxt).contains(comp.getId().toString());
        assertThat(licenseTxt).contains(delivery.getLicenseId().toString());
        assertThat(licenseTxt).contains("@owner_one");
        assertThat(licenseTxt).contains("delivered to one licensee only");
        assertThat(licenseTxt).contains("not legal advice");

        // After download: /api/me/components shows downloadCount=1 and licenseId
        mockMvc.perform(get("/api/me/components")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$[0].downloadCount").value(1))
            .andExpect(jsonPath("$[0].licenseId").value(delivery.getLicenseId().toString()));
    }

    @Test
    void nonOwnerMemberGets404() throws Exception {
        Component comp = createAcquiredComponent("Owned Card", owner, defaultValidZip());

        mockMvc.perform(get("/api/me/components/" + comp.getId() + "/download")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + otherMemberToken))
            .andExpect(status().isNotFound());

        mockMvc.perform(get("/api/me/components")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + otherMemberToken))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.length()").value(0));
    }

    @Test
    void nonOwnerAdminGets404() throws Exception {
        Component comp = createAcquiredComponent("Owned Card", owner, defaultValidZip());

        mockMvc.perform(get("/api/me/components/" + comp.getId() + "/download")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
            .andExpect(status().isNotFound());
    }

    @Test
    void heldOnlyUserGets404() throws Exception {
        String sourceKey = storageService.savePrivateFile(defaultValidZip(), ".zip");
        Instant now = Instant.now();
        Component comp = componentRepository.save(new Component(
            UUID.randomUUID(),
            "Held Card",
            "Desc",
            new String[]{"ui"},
            ComponentCategory.card,
            ComponentStatus.HELD,
            now.minusSeconds(60),
            "preview.png",
            "orig.png",
            sourceKey,
            "srcsha",
            admin.getId(),
            now
        ));
        claimRepository.save(new Claim(UUID.randomUUID(), comp.getId(), owner.getId(), now.plusSeconds(300), now));

        mockMvc.perform(get("/api/me/components/" + comp.getId() + "/download")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken))
            .andExpect(status().isNotFound());
    }

    @Test
    void anonymousGets401() throws Exception {
        mockMvc.perform(get("/api/me/components"))
            .andExpect(status().isUnauthorized());
        mockMvc.perform(get("/api/me/components/" + UUID.randomUUID() + "/download"))
            .andExpect(status().isUnauthorized());
    }

    @Test
    void authAndOwnershipChecksHappenBeforeAnyStreamingStarts() throws Exception {
        // Point sourceZipPath at a non-existent file: if streaming/reading started before auth/ownership,
        // the server would throw 500 instead of 401/404 with JSON error body and zero zip bytes.
        Instant now = Instant.now();
        Component comp = new Component(
            UUID.randomUUID(),
            "Unreadable Source Card",
            "Desc",
            new String[]{"ui"},
            ComponentCategory.card,
            ComponentStatus.ACQUIRED,
            now.minusSeconds(120),
            "preview.png",
            "orig.png",
            "missing-file-should-never-be-opened.zip",
            "deadbeef",
            admin.getId(),
            now
        );
        comp.markAcquired(owner.getId());
        comp = componentRepository.save(comp);

        MvcResult anon = mockMvc.perform(get("/api/me/components/" + comp.getId() + "/download"))
            .andExpect(status().isUnauthorized())
            .andReturn();
        assertThat(anon.getResponse().getContentType()).contains("application/json");

        MvcResult nonOwner = mockMvc.perform(get("/api/me/components/" + comp.getId() + "/download")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + otherMemberToken))
            .andExpect(status().isNotFound())
            .andReturn();
        assertThat(nonOwner.getResponse().getContentType()).contains("application/json");
    }

    @Test
    void twoParallelFirstDownloadsProduceOneDeliveryAndIdenticalBytes() throws Exception {
        runParallelDownloadRace(2);
    }

    @Test
    void tenParallelFirstDownloadsProduceOneDeliveryAndIdenticalBytes() throws Exception {
        runParallelDownloadRace(10);
    }

    @Test
    void downloadCreatesAuditRowWithUserIdDeliveryIdVersionIpAndTruncatedUserAgent() throws Exception {
        Component comp = createAcquiredComponent("Audit Card", owner, defaultValidZip());
        String longUa = "Agent/" + "x".repeat(300);

        mockMvc.perform(get("/api/me/components/" + comp.getId() + "/download")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
                .header(HttpHeaders.USER_AGENT, longUa))
            .andExpect(status().isOk());

        Delivery delivery = deliveryRepository.findByComponentId(comp.getId()).orElseThrow();
        List<Download> logs = downloadRepository.findByDeliveryIdOrderByDownloadedAtDesc(delivery.getId());
        assertThat(logs).hasSize(1);
        Download row = logs.get(0);
        assertThat(row.getUserId()).isEqualTo(owner.getId());
        assertThat(row.getDeliveryId()).isEqualTo(delivery.getId());
        assertThat(row.getVersion()).isEqualTo(1);
        assertThat(row.getIpAddress()).isNotBlank();
        assertThat(row.getUserAgent()).hasSize(256);
        assertThat(row.getDownloadedAt()).isNotNull();
    }

    @Test
    void downloadRateLimitReturns429WithRetryAfter() throws Exception {
        Component comp = createAcquiredComponent("Rate Card", owner, defaultValidZip());

        for (int i = 0; i < 10; i++) {
            mockMvc.perform(get("/api/me/components/" + comp.getId() + "/download")
                    .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken))
                .andExpect(status().isOk());
        }

        mockMvc.perform(get("/api/me/components/" + comp.getId() + "/download")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken))
            .andExpect(status().isTooManyRequests())
            .andExpect(header().exists(HttpHeaders.RETRY_AFTER))
            .andExpect(jsonPath("$.code").value("RATE_LIMITED"));
    }

    @Test
    void hostileTitleSanitizedInContentDisposition() throws Exception {
        Component comp = createAcquiredComponent("../../etc/passwd\"; evil=\"1\r\nX-Injected: true", owner, defaultValidZip());

        MvcResult result = mockMvc.perform(get("/api/me/components/" + comp.getId() + "/download")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken))
            .andExpect(status().isOk())
            .andReturn();

        String disposition = result.getResponse().getHeader(HttpHeaders.CONTENT_DISPOSITION);
        assertThat(disposition).isEqualTo("attachment; filename=\"etc-passwd-evil-1-x-injected-true.zip\"");
        assertThat(result.getResponse().getHeader("X-Injected")).isNull();
    }

    @Test
    void responsesNeverLeakPrivatePaths() throws Exception {
        Component comp = createAcquiredComponent("Leak Check", owner, defaultValidZip());
        mockMvc.perform(get("/api/me/components/" + comp.getId() + "/download")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken))
            .andExpect(status().isOk());

        Delivery delivery = deliveryRepository.findByComponentId(comp.getId()).orElseThrow();
        String privateRootStr = storageService.getPrivateRoot().toString();

        String meJson = mockMvc.perform(get("/api/me/components")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken))
            .andExpect(status().isOk())
            .andReturn().getResponse().getContentAsString();
        assertThat(meJson).doesNotContain(privateRootStr);
        assertThat(meJson).doesNotContain(delivery.getFilePath());
        assertThat(meJson).doesNotContain(comp.getSourceZipPath());

        String adminJson = mockMvc.perform(get("/api/admin/deliveries/lookup")
                .param("licenseId", delivery.getLicenseId().toString())
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
            .andExpect(status().isOk())
            .andReturn().getResponse().getContentAsString();
        assertThat(adminJson).doesNotContain(privateRootStr);
        assertThat(adminJson).doesNotContain(delivery.getFilePath());
        assertThat(adminJson).doesNotContain(comp.getSourceZipPath());
    }

    @Test
    void largeNearCapZipStreamsWithMatchingContentLength() throws Exception {
        // 3 files x ~750KB = ~2.25MB uncompressed (under 1MB per entry, 5MB total, and 50:1 compression ratio caps)
        byte[] largeZip = buildZip(Map.of(
            "Part1.jsx", randomJsPayload(42, 750_000),
            "Part2.js", randomJsPayload(43, 750_000),
            "Part3.js", randomJsPayload(44, 750_000)
        ));
        Component comp = createAcquiredComponent("Large Stream Card", owner, largeZip);

        MvcResult result = performDownload(get("/api/me/components/" + comp.getId() + "/download")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken));
        assertThat(result.getResponse().getStatus()).isEqualTo(200);

        byte[] body = result.getResponse().getContentAsByteArray();
        assertThat(result.getResponse().getContentLengthLong()).isEqualTo(body.length);
        Map<String, byte[]> entries = readZipEntries(body);
        assertThat(entries).containsKeys("Part1.jsx", "Part2.js", "Part3.js", "LICENSE.txt");
    }

    @Test
    void nonUtf8EntryIsSkippedWithWarningAndPreservedUntouched(CapturedOutput output) throws Exception {
        byte[] nonUtf8 = new byte[]{(byte) 0xFF, (byte) 0xFE, 0x41, 0x42, 0x0A};
        byte[] sourceZip = buildZip(Map.of(
            "Card.jsx", "export default function Card() { return null; }\n".getBytes(StandardCharsets.UTF_8),
            "legacy.txt", nonUtf8
        ));
        Component comp = createAcquiredComponent("Encoding Card", owner, sourceZip);

        MvcResult result = performDownload(get("/api/me/components/" + comp.getId() + "/download")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken));
        assertThat(result.getResponse().getStatus()).isEqualTo(200);

        Map<String, byte[]> entries = readZipEntries(result.getResponse().getContentAsByteArray());
        assertThat(entries.get("legacy.txt")).isEqualTo(nonUtf8);
        assertThat(output.getOut()).contains("Skipping license header stamp for non-UTF-8 entry 'legacy.txt'");
    }

    @Test
    void adminDeliveryLookupByLicenseIdAndSha256WorksForAdminAnd403ForMember() throws Exception {
        Component comp = createAcquiredComponent("Lookup Card", owner, defaultValidZip());
        mockMvc.perform(get("/api/me/components/" + comp.getId() + "/download")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken))
            .andExpect(status().isOk());

        Delivery delivery = deliveryRepository.findByComponentId(comp.getId()).orElseThrow();

        mockMvc.perform(get("/api/admin/deliveries/lookup")
                .param("licenseId", delivery.getLicenseId().toString())
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.length()").value(1))
            .andExpect(jsonPath("$[0].ownerHandle").value("owner_one"))
            .andExpect(jsonPath("$[0].sha256").value(delivery.getSha256()))
            .andExpect(jsonPath("$[0].downloadCount").value(1));

        mockMvc.perform(get("/api/admin/deliveries/lookup")
                .param("sha256", delivery.getSha256())
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.length()").value(1))
            .andExpect(jsonPath("$[0].licenseId").value(delivery.getLicenseId().toString()));

        mockMvc.perform(get("/api/admin/deliveries/lookup")
                .param("licenseId", delivery.getLicenseId().toString())
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken))
            .andExpect(status().isForbidden());
    }

    @Test
    void orphanDeliveryFilesOlderThanGracePeriodAreCleanedUpWhileReferencedAndFreshFilesAreKept(
        @Autowired com.oneoff.service.DeliveryService deliveryService
    ) throws Exception {
        Component comp = createAcquiredComponent("Orphan Guard Card", owner, defaultValidZip());
        performDownload(get("/api/me/components/" + comp.getId() + "/download")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken));
        Delivery delivery = deliveryRepository.findByComponentId(comp.getId()).orElseThrow();

        String origImgKey = storageService.savePrivateFile("pngbytes".getBytes(StandardCharsets.UTF_8), ".png");
        comp = componentRepository.findById(comp.getId()).orElseThrow();

        java.nio.file.Path privateRoot = storageService.getPrivateRoot();
        java.nio.file.Path deliveriesRoot = storageService.getPrivateDeliveriesRoot();
        java.nio.file.Path oldOrphan = deliveriesRoot.resolve("orphan-old-" + UUID.randomUUID() + ".zip");
        java.nio.file.Path freshOrphan = deliveriesRoot.resolve("orphan-fresh-" + UUID.randomUUID() + ".zip");
        java.nio.file.Files.writeString(oldOrphan, "stale");
        java.nio.file.Files.writeString(freshOrphan, "fresh");
        java.nio.file.attribute.FileTime twoHoursAgo = java.nio.file.attribute.FileTime.from(Instant.now().minusSeconds(7200));
        java.nio.file.Files.setLastModifiedTime(oldOrphan, twoHoursAgo);
        // Age component source zip and original screenshot in privateRoot to 2 hours ago
        java.nio.file.Files.setLastModifiedTime(privateRoot.resolve(comp.getSourceZipPath()), twoHoursAgo);
        java.nio.file.Files.setLastModifiedTime(privateRoot.resolve(origImgKey), twoHoursAgo);

        int removed = deliveryService.cleanupOrphanDeliveryFiles(3600);
        assertThat(removed).isGreaterThanOrEqualTo(1);
        assertThat(java.nio.file.Files.exists(oldOrphan)).isFalse();
        assertThat(java.nio.file.Files.exists(freshOrphan)).isTrue();
        assertThat(java.nio.file.Files.exists(storageService.resolveDeliverySafe(delivery.getFilePath()))).isTrue();
        assertThat(java.nio.file.Files.exists(privateRoot.resolve(comp.getSourceZipPath()))).isTrue();
        assertThat(java.nio.file.Files.exists(privateRoot.resolve(origImgKey))).isTrue();
    }

    @Test
    void legacyDeliveryFileInPrivateRootIsStillServedAndNeverDeletedByCleanup(
        @Autowired com.oneoff.service.DeliveryService deliveryService
    ) throws Exception {
        byte[] legacyBytes = defaultValidZip();
        String legacyKey = storageService.savePrivateFile(legacyBytes, ".zip");
        Component comp = createAcquiredComponent("Legacy Layout Card", owner, defaultValidZip());
        Claim claim = claimRepository.findByComponentIdAndState(comp.getId(), ClaimState.CONFIRMED).orElseThrow();
        Delivery legacyDelivery = deliveryRepository.save(new Delivery(
            UUID.randomUUID(),
            comp.getId(),
            claim.getId(),
            owner.getId(),
            UUID.randomUUID(),
            1,
            legacyKey,
            sha256Hex(legacyBytes),
            Instant.now().minusSeconds(7200)
        ));

        java.nio.file.Path legacyPath = storageService.resolveDeliverySafe(legacyDelivery.getFilePath());
        java.nio.file.Files.setLastModifiedTime(
            legacyPath,
            java.nio.file.attribute.FileTime.from(Instant.now().minusSeconds(7200))
        );

        deliveryService.cleanupOrphanDeliveryFiles(3600);
        assertThat(java.nio.file.Files.exists(legacyPath)).isTrue();

        MvcResult res = performDownload(get("/api/me/components/" + comp.getId() + "/download")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken));
        assertThat(res.getResponse().getStatus()).isEqualTo(200);
        assertThat(res.getResponse().getContentAsByteArray()).isEqualTo(legacyBytes);
    }

    private void runParallelDownloadRace(int threads) throws Exception {
        Component comp = createAcquiredComponent("Race Card " + threads, owner, defaultValidZip());
        CountDownLatch ready = new CountDownLatch(threads);
        CountDownLatch start = new CountDownLatch(1);
        ExecutorService pool = Executors.newFixedThreadPool(threads);
        List<Future<byte[]>> futures = new ArrayList<>();

        for (int i = 0; i < threads; i++) {
            futures.add(pool.submit(() -> {
                ready.countDown();
                start.await();
                MvcResult res = performDownload(get("/api/me/components/" + comp.getId() + "/download")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken));
                assertThat(res.getResponse().getStatus()).isEqualTo(200);
                return res.getResponse().getContentAsByteArray();
            }));
        }

        long zipCountBefore;
        try (var files = java.nio.file.Files.list(storageService.getPrivateDeliveriesRoot())) {
            zipCountBefore = files.filter(p -> p.getFileName().toString().endsWith(".zip")).count();
        }
        ready.await();
        start.countDown();

        byte[] baseline = null;
        for (Future<byte[]> f : futures) {
            byte[] bytes = f.get();
            if (baseline == null) {
                baseline = bytes;
            } else {
                assertThat(bytes).isEqualTo(baseline);
            }
        }
        pool.shutdown();

        Delivery delivery = deliveryRepository.findByComponentId(comp.getId()).orElseThrow();
        assertThat(delivery.getFilePath()).startsWith("deliveries/");
        assertThat(deliveryRepository.findAll()).hasSize(1);
        assertThat(downloadRepository.countByDeliveryId(delivery.getId())).isEqualTo(threads);
        try (var files = java.nio.file.Files.list(storageService.getPrivateDeliveriesRoot())) {
            long zipCountAfter = files.filter(p -> p.getFileName().toString().endsWith(".zip")).count();
            // Exactly 1 winning delivery zip added (loser files cleaned up)
            assertThat(zipCountAfter).isEqualTo(zipCountBefore + 1);
        }
    }

    private Component createAcquiredComponent(String title, User componentOwner, byte[] zipBytes) throws Exception {
        String sourceKey = storageService.savePrivateFile(zipBytes, ".zip");
        Instant now = Instant.now();
        Component comp = new Component(
            UUID.randomUUID(),
            title,
            "Component description",
            new String[]{"ui"},
            ComponentCategory.card,
            ComponentStatus.ACQUIRED,
            now.minusSeconds(120),
            "preview.png",
            "orig.png",
            sourceKey,
            sha256Hex(zipBytes),
            admin.getId(),
            now
        );
        comp.markAcquired(componentOwner.getId());
        comp = componentRepository.save(comp);
        Claim claim = new Claim(UUID.randomUUID(), comp.getId(), componentOwner.getId(), now.plusSeconds(300), now);
        claim.markConfirmed(now);
        claimRepository.save(claim);
        return comp;
    }

    private byte[] defaultValidZip() throws IOException {
        return buildZip(Map.of(
            "Component.jsx", "export default function Component() { return <div>Hi</div>; }\n".getBytes(StandardCharsets.UTF_8),
            "README.md", "# Component\n".getBytes(StandardCharsets.UTF_8)
        ));
    }

    private byte[] buildZip(Map<String, byte[]> files) throws IOException {
        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        try (ZipOutputStream zos = new ZipOutputStream(baos)) {
            for (var entry : files.entrySet()) {
                zos.putNextEntry(new ZipEntry(entry.getKey()));
                zos.write(entry.getValue());
                zos.closeEntry();
            }
        }
        return baos.toByteArray();
    }

    private Map<String, byte[]> readZipEntries(byte[] zipBytes) throws IOException {
        Map<String, byte[]> result = new HashMap<>();
        try (ZipInputStream zis = new ZipInputStream(new ByteArrayInputStream(zipBytes))) {
            ZipEntry entry;
            while ((entry = zis.getNextEntry()) != null) {
                result.put(entry.getName(), zis.readAllBytes());
            }
        }
        return result;
    }

    private MvcResult performDownload(MockHttpServletRequestBuilder request) throws Exception {
        MvcResult res = mockMvc.perform(request).andReturn();
        if (res.getRequest().isAsyncStarted()) {
            res = mockMvc.perform(asyncDispatch(res)).andReturn();
        }
        return res;
    }

    private byte[] randomJsPayload(long seed, int length) {
        Random rng = new Random(seed);
        String alphabet = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
        byte[] prefix = "export const data = \"".getBytes(StandardCharsets.UTF_8);
        byte[] suffix = "\";\n".getBytes(StandardCharsets.UTF_8);
        byte[] out = new byte[length];
        System.arraycopy(prefix, 0, out, 0, prefix.length);
        for (int i = prefix.length; i < length - suffix.length; i++) {
            out[i] = (byte) alphabet.charAt(rng.nextInt(alphabet.length()));
        }
        System.arraycopy(suffix, 0, out, length - suffix.length, suffix.length);
        return out;
    }

    private String sha256Hex(byte[] bytes) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        return HexFormat.of().formatHex(md.digest(bytes));
    }
}
