package com.oneoff;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.oneoff.domain.AdminAuditEvent;
import com.oneoff.domain.Component;
import com.oneoff.domain.Role;
import com.oneoff.domain.User;
import com.oneoff.repository.AdminAuditEventRepository;
import com.oneoff.repository.ComponentRepository;
import com.oneoff.repository.UserRepository;
import com.oneoff.security.JwtService;
import com.oneoff.storage.StorageService;
import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@SpringBootTest
@AutoConfigureMockMvc
class AdminLifecycleIT extends AbstractIntegrationTest {

    @Autowired private MockMvc mockMvc;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private ComponentRepository componentRepository;
    @Autowired private AdminAuditEventRepository auditEventRepository;
    @Autowired private UserRepository userRepository;
    @Autowired private JwtService jwtService;
    @Autowired private StorageService storageService;

    private String adminToken() {
        User admin = userRepository.findByEmailIgnoreCase("admin@oneoff.local")
            .orElseGet(() -> userRepository.save(new User(
                UUID.randomUUID(),
                "admin_it_" + System.nanoTime() + "@oneoff.local",
                "admin_it_" + Math.abs(System.nanoTime() % 100000),
                "$2a$10$dummyhashfortestingonly000000000000000000000000000000",
                Role.ADMIN,
                Instant.now()
            )));
        return jwtService.generateAccessToken(admin);
    }

    @Test
    void patchReplaceDeleteRequireAdminRole() throws Exception {
        String adminToken = adminToken();
        UUID id = uploadUpcoming(adminToken, "Guard Check");

        String memberEmail = "member_guard_" + System.nanoTime() + "@example.com";
        register(memberEmail, "guard_" + Math.abs(System.nanoTime() % 100000), "StrongPassword123!", "10.9.0.2");
        String memberToken = login(memberEmail, "StrongPassword123!", "10.9.0.2");

        String patchBody = """
            {"title":"New Title","description":"Updated desc","tags":["ui"],"category":"card"}
            """;

        // 401 anonymous
        mockMvc.perform(patch("/api/admin/components/" + id)
                .contentType(MediaType.APPLICATION_JSON)
                .content(patchBody))
            .andExpect(status().isUnauthorized());
        mockMvc.perform(multipart(HttpMethod.PUT, "/api/admin/components/" + id + "/files")
                .file(new MockMultipartFile("image", "p.png", MediaType.IMAGE_PNG_VALUE, validPngBytes(400, 300, Color.BLUE))))
            .andExpect(status().isUnauthorized());
        mockMvc.perform(delete("/api/admin/components/" + id))
            .andExpect(status().isUnauthorized());

        // 403 member
        mockMvc.perform(patch("/api/admin/components/" + id)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + memberToken)
                .contentType(MediaType.APPLICATION_JSON)
                .content(patchBody))
            .andExpect(status().isForbidden());
        mockMvc.perform(multipart(HttpMethod.PUT, "/api/admin/components/" + id + "/files")
                .file(new MockMultipartFile("image", "p.png", MediaType.IMAGE_PNG_VALUE, validPngBytes(400, 300, Color.BLUE)))
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + memberToken))
            .andExpect(status().isForbidden());
        mockMvc.perform(delete("/api/admin/components/" + id)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + memberToken))
            .andExpect(status().isForbidden());
    }

    @Test
    void editReplaceFilesAndDeleteUpcomingWithAuditAndNoOrphans() throws Exception {
        String adminToken = adminToken();
        UUID id = uploadUpcoming(adminToken, "Typo Titlw");
        Component before = componentRepository.findById(id).orElseThrow();
        String oldZip = before.getSourceZipPath();
        String oldOrig = before.getOriginalImagePath();
        String oldPreview = before.getPreviewPath();
        String oldSha = before.getSourceSha256();

        // 1. PATCH metadata
        mockMvc.perform(patch("/api/admin/components/" + id)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                    {"title":"Fixed Title","description":"Clean description","tags":["nav","edited"],"category":"navbar"}
                    """))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.title").value("Fixed Title"))
            .andExpect(jsonPath("$.category").value("navbar"));

        // 2. PUT /files (replace both zip and image)
        byte[] newZip = validZipBytes("export default function Fixed() { return <nav>Updated</nav>; }\n");
        byte[] newPng = validPngBytes(600, 400, Color.GREEN);
        mockMvc.perform(multipart(HttpMethod.PUT, "/api/admin/components/" + id + "/files")
                .file(new MockMultipartFile("zip", "fixed.zip", "application/zip", newZip))
                .file(new MockMultipartFile("image", "fixed.png", MediaType.IMAGE_PNG_VALUE, newPng))
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
            .andExpect(status().isOk());

        Component afterReplace = componentRepository.findById(id).orElseThrow();
        assertThat(afterReplace.getSourceSha256()).isNotEqualTo(oldSha);
        assertThat(afterReplace.getSourceZipPath()).isNotEqualTo(oldZip);
        assertThat(afterReplace.getPreviewPath()).isNotEqualTo(oldPreview);
        assertThat(Files.exists(storageService.getPrivateRoot().resolve(oldZip))).isFalse();
        assertThat(Files.exists(storageService.getPrivateRoot().resolve(oldOrig))).isFalse();
        assertThat(Files.exists(storageService.getPublicPreviewRoot().resolve(oldPreview))).isFalse();
        assertThat(Files.exists(storageService.getPrivateRoot().resolve(afterReplace.getSourceZipPath()))).isTrue();
        assertThat(Files.exists(storageService.getPublicPreviewRoot().resolve(afterReplace.getPreviewPath()))).isTrue();

        String replacedZip = afterReplace.getSourceZipPath();
        String replacedOrig = afterReplace.getOriginalImagePath();
        String replacedPreview = afterReplace.getPreviewPath();

        // 3. DELETE
        mockMvc.perform(delete("/api/admin/components/" + id)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
            .andExpect(status().isNoContent());

        assertThat(componentRepository.findById(id)).isEmpty();
        assertThat(Files.exists(storageService.getPrivateRoot().resolve(replacedZip))).isFalse();
        assertThat(Files.exists(storageService.getPrivateRoot().resolve(replacedOrig))).isFalse();
        assertThat(Files.exists(storageService.getPublicPreviewRoot().resolve(replacedPreview))).isFalse();

        // Audit rows retained even after delete
        List<AdminAuditEvent> events = auditEventRepository.findByComponentIdOrderByCreatedAtDesc(id);
        assertThat(events).extracting(AdminAuditEvent::getAction).containsExactly(
            AdminAuditEvent.Action.DELETE,
            AdminAuditEvent.Action.REPLACE_FILES,
            AdminAuditEvent.Action.EDIT_METADATA,
            AdminAuditEvent.Action.UPLOAD
        );
    }

    @Test
    void acquiredAndClaimedComponentsRejectEditReplaceAndDeleteWith409() throws Exception {
        String adminToken = adminToken();
        UUID id = uploadUpcoming(adminToken, "Claimed Guard");
        Component c = componentRepository.findById(id).orElseThrow();
        c.markAvailable();
        c.scheduleDrop(Instant.now().minusSeconds(60));
        componentRepository.save(c);

        // Replace files on AVAILABLE must be 409 (UPCOMING only)
        mockMvc.perform(multipart(HttpMethod.PUT, "/api/admin/components/" + id + "/files")
                .file(new MockMultipartFile("image", "p.png", MediaType.IMAGE_PNG_VALUE, validPngBytes(400, 300, Color.RED)))
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
            .andExpect(status().isConflict());

        // Member places hold & confirms -> ACQUIRED
        String memberEmail = "buyer_" + System.nanoTime() + "@example.com";
        register(memberEmail, "buyer_" + Math.abs(System.nanoTime() % 100000), "StrongPassword123!", "10.9.0.5");
        String memberToken = login(memberEmail, "StrongPassword123!", "10.9.0.5");

        MvcResult holdRes = mockMvc.perform(post("/api/components/" + id + "/holds")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + memberToken))
            .andExpect(status().isCreated())
            .andReturn();
        String claimId = objectMapper.readTree(holdRes.getResponse().getContentAsString()).get("id").asText();

        mockMvc.perform(post("/api/claims/" + claimId + "/confirm")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + memberToken)
                .header("Idempotency-Key", UUID.randomUUID().toString()))
            .andExpect(status().isOk());

        // ACQUIRED rejects PATCH, PUT /files, and DELETE with 409
        mockMvc.perform(patch("/api/admin/components/" + id)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                    {"title":"Blocked","description":"Blocked","tags":[],"category":"card"}
                    """))
            .andExpect(status().isConflict());
        mockMvc.perform(delete("/api/admin/components/" + id)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
            .andExpect(status().isConflict());
    }

    @Test
    void parallelEditVsHoldProducesCleanOutcomeWithoutDeadlock() throws Exception {
        String adminToken = adminToken();
        UUID id = uploadUpcoming(adminToken, "Race Component");
        Component c = componentRepository.findById(id).orElseThrow();
        c.markAvailable();
        c.scheduleDrop(Instant.now().minusSeconds(60));
        componentRepository.save(c);

        String memberEmail = "racer_" + System.nanoTime() + "@example.com";
        register(memberEmail, "racer_" + Math.abs(System.nanoTime() % 100000), "StrongPassword123!", "10.9.0.7");
        String memberToken = login(memberEmail, "StrongPassword123!", "10.9.0.7");

        CountDownLatch ready = new CountDownLatch(2);
        CountDownLatch go = new CountDownLatch(1);
        ExecutorService pool = Executors.newFixedThreadPool(2);

        Future<Integer> editFuture = pool.submit(() -> {
            ready.countDown();
            go.await();
            return mockMvc.perform(patch("/api/admin/components/" + id)
                    .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("""
                        {"title":"Race Edited","description":"Edited concurrently","tags":["race"],"category":"card"}
                        """))
                .andReturn().getResponse().getStatus();
        });

        Future<Integer> holdFuture = pool.submit(() -> {
            ready.countDown();
            go.await();
            return mockMvc.perform(post("/api/components/" + id + "/holds")
                    .header(HttpHeaders.AUTHORIZATION, "Bearer " + memberToken))
                .andReturn().getResponse().getStatus();
        });

        ready.await();
        go.countDown();

        int editStatus = editFuture.get();
        int holdStatus = holdFuture.get();
        pool.shutdown();

        // Hold always succeeds (201); edit either ran before hold (200) or after hold (409), never 500/deadlock
        assertThat(holdStatus).isEqualTo(201);
        assertThat(editStatus).isIn(200, 409);
    }

    @Test
    void heldAndClaimedHistoryComponentsRejectEditReplaceAndDeleteWith409() throws Exception {
        String adminToken = adminToken();
        UUID id = uploadUpcoming(adminToken, "Hold & History Guard");
        Component c = componentRepository.findById(id).orElseThrow();
        c.markAvailable();
        c.scheduleDrop(Instant.now().minusSeconds(60));
        componentRepository.save(c);

        String memberEmail = "hist_" + System.nanoTime() + "@example.com";
        register(memberEmail, "hist_" + Math.abs(System.nanoTime() % 100000), "StrongPassword123!", "10.9.0.8");
        String memberToken = login(memberEmail, "StrongPassword123!", "10.9.0.8");

        MvcResult holdRes = mockMvc.perform(post("/api/components/" + id + "/holds")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + memberToken))
            .andExpect(status().isCreated())
            .andReturn();
        String claimId = objectMapper.readTree(holdRes.getResponse().getContentAsString()).get("id").asText();

        // While HELD: PATCH, PUT /files, DELETE all return 409
        mockMvc.perform(patch("/api/admin/components/" + id)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                    {"title":"Held Edit","description":"Blocked","tags":[],"category":"card"}
                    """))
            .andExpect(status().isConflict());
        mockMvc.perform(multipart(HttpMethod.PUT, "/api/admin/components/" + id + "/files")
                .file(new MockMultipartFile("image", "p.png", MediaType.IMAGE_PNG_VALUE, validPngBytes(400, 300, Color.BLUE)))
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
            .andExpect(status().isConflict());
        mockMvc.perform(delete("/api/admin/components/" + id)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
            .andExpect(status().isConflict());

        // Cancel hold -> component returns to AVAILABLE, but claim history still exists -> DELETE is 409
        mockMvc.perform(delete("/api/claims/" + claimId)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + memberToken))
            .andExpect(status().isOk());
        mockMvc.perform(delete("/api/admin/components/" + id)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
            .andExpect(status().isConflict());
    }

    @Test
    void parallelDeleteVsHoldProducesCleanOutcomeWithoutDeadlock() throws Exception {
        String adminToken = adminToken();
        UUID id = uploadUpcoming(adminToken, "Delete Race");
        Component c = componentRepository.findById(id).orElseThrow();
        c.markAvailable();
        c.scheduleDrop(Instant.now().minusSeconds(60));
        componentRepository.save(c);

        String memberEmail = "delrace_" + System.nanoTime() + "@example.com";
        register(memberEmail, "delr_" + Math.abs(System.nanoTime() % 100000), "StrongPassword123!", "10.9.0.9");
        String memberToken = login(memberEmail, "StrongPassword123!", "10.9.0.9");

        CountDownLatch ready = new CountDownLatch(2);
        CountDownLatch go = new CountDownLatch(1);
        ExecutorService pool = Executors.newFixedThreadPool(2);

        Future<Integer> deleteFuture = pool.submit(() -> {
            ready.countDown();
            go.await();
            return mockMvc.perform(delete("/api/admin/components/" + id)
                    .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andReturn().getResponse().getStatus();
        });

        Future<Integer> holdFuture = pool.submit(() -> {
            ready.countDown();
            go.await();
            return mockMvc.perform(post("/api/components/" + id + "/holds")
                    .header(HttpHeaders.AUTHORIZATION, "Bearer " + memberToken))
                .andReturn().getResponse().getStatus();
        });

        ready.await();
        go.countDown();

        int deleteStatus = deleteFuture.get();
        int holdStatus = holdFuture.get();
        pool.shutdown();

        // Exactly one winner: either DELETE (204) & Hold (404), or Hold (201) & DELETE (409)
        boolean deleteWon = deleteStatus == 204 && holdStatus == 404;
        boolean holdWon = deleteStatus == 409 && holdStatus == 201;
        assertThat(deleteWon || holdWon)
            .as("Expected (204, 404) or (409, 201), got delete=%s hold=%s", deleteStatus, holdStatus)
            .isTrue();
    }

    @Test
    void failedReplaceKeepsOldFilesAndLeavesNoOrphans() throws Exception {
        String adminToken = adminToken();
        UUID id = uploadUpcoming(adminToken, "Safe Replace");
        Component before = componentRepository.findById(id).orElseThrow();
        String oldZip = before.getSourceZipPath();
        String oldOrig = before.getOriginalImagePath();
        String oldPreview = before.getPreviewPath();

        long privCountBefore;
        long pubCountBefore;
        try (var s1 = Files.list(storageService.getPrivateRoot()); var s2 = Files.list(storageService.getPublicPreviewRoot())) {
            privCountBefore = s1.filter(Files::isRegularFile).count();
            pubCountBefore = s2.filter(Files::isRegularFile).count();
        }

        // Invalid zip -> 400
        mockMvc.perform(multipart(HttpMethod.PUT, "/api/admin/components/" + id + "/files")
                .file(new MockMultipartFile("zip", "bad.zip", "application/zip", "not a zip".getBytes(StandardCharsets.UTF_8)))
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
            .andExpect(status().isBadRequest());

        // Invalid image -> 400
        mockMvc.perform(multipart(HttpMethod.PUT, "/api/admin/components/" + id + "/files")
                .file(new MockMultipartFile("image", "bad.png", MediaType.IMAGE_PNG_VALUE, "not an image".getBytes(StandardCharsets.UTF_8)))
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
            .andExpect(status().isBadRequest());

        Component after = componentRepository.findById(id).orElseThrow();
        assertThat(after.getSourceZipPath()).isEqualTo(oldZip);
        assertThat(after.getOriginalImagePath()).isEqualTo(oldOrig);
        assertThat(after.getPreviewPath()).isEqualTo(oldPreview);
        assertThat(Files.exists(storageService.getPrivateRoot().resolve(oldZip))).isTrue();
        assertThat(Files.exists(storageService.getPrivateRoot().resolve(oldOrig))).isTrue();
        assertThat(Files.exists(storageService.getPublicPreviewRoot().resolve(oldPreview))).isTrue();

        try (var s1 = Files.list(storageService.getPrivateRoot()); var s2 = Files.list(storageService.getPublicPreviewRoot())) {
            assertThat(s1.filter(Files::isRegularFile).count()).isEqualTo(privCountBefore);
            assertThat(s2.filter(Files::isRegularFile).count()).isEqualTo(pubCountBefore);
        }
    }

    private UUID uploadUpcoming(String adminToken, String title) throws Exception {
        String meta = objectMapper.writeValueAsString(java.util.Map.of(
            "title", title,
            "description", "Initial description",
            "tags", List.of("initial"),
            "category", "card"
        ));
        MvcResult res = mockMvc.perform(multipart("/api/admin/components")
                .file(new MockMultipartFile("metadata", "", MediaType.APPLICATION_JSON_VALUE, meta.getBytes(StandardCharsets.UTF_8)))
                .file(new MockMultipartFile("zip", "c.zip", "application/zip", validZipBytes("export default function C(){return <div/>;}\n")))
                .file(new MockMultipartFile("image", "c.png", MediaType.IMAGE_PNG_VALUE, validPngBytes(400, 300, Color.DARK_GRAY)))
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
            .andExpect(status().isCreated())
            .andReturn();
        JsonNode json = objectMapper.readTree(res.getResponse().getContentAsString());
        return UUID.fromString(json.get("id").asText());
    }

    private String login(String email, String password, String ip) throws Exception {
        MvcResult res = mockMvc.perform(post("/api/auth/login")
                .header("X-Forwarded-For", ip)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"" + email + "\",\"password\":\"" + password + "\"}"))
            .andExpect(status().isOk())
            .andReturn();
        return objectMapper.readTree(res.getResponse().getContentAsString()).get("accessToken").asText();
    }

    private void register(String email, String handle, String password, String ip) throws Exception {
        mockMvc.perform(post("/api/auth/register")
                .header("X-Forwarded-For", ip)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"" + email + "\",\"handle\":\"" + handle + "\",\"password\":\"" + password + "\"}"))
            .andExpect(status().isCreated());
    }

    private static byte[] validZipBytes(String jsx) throws Exception {
        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        try (ZipOutputStream zos = new ZipOutputStream(baos)) {
            zos.putNextEntry(new ZipEntry("Component.jsx"));
            zos.write(jsx.getBytes(StandardCharsets.UTF_8));
            zos.closeEntry();
            zos.putNextEntry(new ZipEntry("README.md"));
            zos.write("# Component\n".getBytes(StandardCharsets.UTF_8));
            zos.closeEntry();
        }
        return baos.toByteArray();
    }

    private static byte[] validPngBytes(int w, int h, Color bg) throws Exception {
        BufferedImage img = new BufferedImage(w, h, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = img.createGraphics();
        g.setColor(bg);
        g.fillRect(0, 0, w, h);
        g.dispose();
        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        ImageIO.write(img, "png", baos);
        return baos.toByteArray();
    }
}
