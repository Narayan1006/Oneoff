package com.oneoff;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.oneoff.domain.Component;
import com.oneoff.repository.ComponentRepository;
import com.oneoff.storage.StorageService;
import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.UUID;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@SpringBootTest
@AutoConfigureMockMvc
class ComponentUploadAndPreviewIT extends AbstractIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private ComponentRepository componentRepository;

    @Autowired
    private StorageService storageService;

    @Value("${oneoff.admin.seed.email}")
    private String adminEmail;

    @Value("${oneoff.admin.seed.password}")
    private String adminPassword;

    @Test
    void adminUploadCreatesUpcomingComponentAndPublicEndpointsServeOnlyMetadataAndWatermarkedPreview() throws Exception {
        String adminToken = login(adminEmail, adminPassword, "10.1.0.1");

        byte[] zipBytes = validZipBytes();
        byte[] pngBytes = validPngBytes(1000, 500);

        MockMultipartFile metadataPart = new MockMultipartFile(
            "metadata",
            "metadata.json",
            MediaType.APPLICATION_JSON_VALUE,
            """
            {"title":"Glass Navbar","description":"Responsive glassmorphic navbar","tags":["navbar","glass"],"category":"navbar"}
            """.getBytes(StandardCharsets.UTF_8)
        );
        MockMultipartFile zipPart = new MockMultipartFile("zip", "navbar.zip", "application/zip", zipBytes);
        MockMultipartFile imgPart = new MockMultipartFile("image", "preview.png", MediaType.IMAGE_PNG_VALUE, pngBytes);

        // Unauthenticated -> 401
        mockMvc.perform(multipart("/api/admin/components").file(metadataPart).file(zipPart).file(imgPart))
            .andExpect(status().isUnauthorized());

        // Member -> 403
        String memberToken = registerAndLoginMember("10.1.0.2");
        mockMvc.perform(multipart("/api/admin/components").file(metadataPart).file(zipPart).file(imgPart)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + memberToken))
            .andExpect(status().isForbidden());

        // Admin -> 201
        MvcResult uploadRes = mockMvc.perform(multipart("/api/admin/components")
                .file(metadataPart)
                .file(zipPart)
                .file(imgPart)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.title").value("Glass Navbar"))
            .andExpect(jsonPath("$.status").value("UPCOMING"))
            .andExpect(jsonPath("$.sourceZipPath").doesNotExist())
            .andExpect(jsonPath("$.originalImagePath").doesNotExist())
            .andReturn();

        String body = uploadRes.getResponse().getContentAsString();
        UUID componentId = UUID.fromString(objectMapper.readTree(body).get("id").asText());
        Component saved = componentRepository.findById(componentId).orElseThrow();

        // Stored filenames are UUIDs (not user-supplied names) and live in their respective roots
        assertThat(saved.getSourceZipPath()).doesNotContain("navbar.zip").endsWith(".zip");
        assertThat(saved.getOriginalImagePath()).doesNotContain("preview.png").endsWith(".png");
        assertThat(Files.exists(storageService.getPrivateRoot().resolve(saved.getSourceZipPath()))).isTrue();
        assertThat(Files.exists(storageService.getPrivateRoot().resolve(saved.getOriginalImagePath()))).isTrue();
        assertThat(Files.exists(storageService.getPublicPreviewRoot().resolve(saved.getPreviewPath()))).isTrue();
        assertThat(saved.getSourceSha256()).hasSize(64);

        // Public GET /api/components/{id} never exposes private paths or sha256
        MvcResult getRes = mockMvc.perform(get("/api/components/" + componentId))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.previewUrl").value("/api/components/" + componentId + "/preview"))
            .andReturn();
        assertThat(getRes.getResponse().getContentAsString())
            .doesNotContain(saved.getSourceZipPath())
            .doesNotContain(saved.getOriginalImagePath())
            .doesNotContain(saved.getPreviewPath())
            .doesNotContain(saved.getSourceSha256())
            .doesNotContain("sourcePath");

        // Public GET /api/components?size=200 clamps page size <= 50 and omits private fields
        MvcResult listRes = mockMvc.perform(get("/api/components?size=200"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.size").value(50))
            .andReturn();
        assertThat(listRes.getResponse().getContentAsString())
            .doesNotContain(saved.getSourceZipPath())
            .doesNotContain(saved.getOriginalImagePath())
            .doesNotContain(saved.getPreviewPath())
            .doesNotContain(saved.getSourceSha256());

        // Public GET /api/components/{id}/preview returns JPEG watermarked preview, NOT original PNG
        // Query params like ?path=../private/secret.zip are ignored and never read from privateRoot
        byte[] previewBytes = mockMvc.perform(get("/api/components/" + componentId + "/preview?path=../private/secret.zip"))
            .andExpect(status().isOk())
            .andExpect(content().contentType(MediaType.IMAGE_JPEG))
            .andReturn().getResponse().getContentAsByteArray();
        assertThat(previewBytes).isNotEqualTo(pngBytes);

        // No private endpoint exists
        mockMvc.perform(get("/api/private/" + saved.getSourceZipPath()))
            .andExpect(status().isUnauthorized());

        // Path traversal on StorageService is blocked
        org.assertj.core.api.Assertions.assertThatThrownBy(() ->
            storageService.resolveSafe(storageService.getPublicPreviewRoot(), "../private/secret.zip")
        ).isInstanceOf(IllegalArgumentException.class);
    }

    private String registerAndLoginMember(String ip) throws Exception {
        String email = "m3_" + UUID.randomUUID() + "@example.com";
        String username = "m3_" + UUID.randomUUID().toString().substring(0, 8);
        mockMvc.perform(post("/api/auth/register")
                .with(req -> { req.setRemoteAddr(ip); return req; })
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"%s\",\"username\":\"%s\",\"password\":\"StrongPassword123!\"}".formatted(email, username)))
            .andExpect(status().isCreated());
        return login(email, "StrongPassword123!", ip);
    }

    private String login(String email, String password, String ip) throws Exception {
        MvcResult res = mockMvc.perform(post("/api/auth/login")
                .with(req -> { req.setRemoteAddr(ip); return req; })
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"%s\",\"password\":\"%s\"}".formatted(email, password)))
            .andExpect(status().isOk())
            .andReturn();
        JsonNode node = objectMapper.readTree(res.getResponse().getContentAsString());
        return node.get("accessToken").asText();
    }

    private static byte[] validZipBytes() throws Exception {
        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        try (ZipOutputStream zos = new ZipOutputStream(baos)) {
            zos.putNextEntry(new ZipEntry("Navbar.jsx"));
            zos.write("export function Navbar() { return <nav>OneOff</nav>; }".getBytes(StandardCharsets.UTF_8));
            zos.closeEntry();
        }
        return baos.toByteArray();
    }

    private static byte[] validPngBytes(int w, int h) throws Exception {
        BufferedImage img = new BufferedImage(w, h, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = img.createGraphics();
        g.setColor(new Color(30, 60, 140));
        g.fillRect(0, 0, w, h);
        g.dispose();
        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        ImageIO.write(img, "png", baos);
        return baos.toByteArray();
    }
}
