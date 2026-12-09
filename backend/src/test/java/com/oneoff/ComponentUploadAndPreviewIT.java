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

    @Autowired private MockMvc mockMvc;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private ComponentRepository componentRepository;
    @Autowired private StorageService storageService;

    @Value("${oneoff.admin.seed.email}")
    private String adminEmail;
    @Value("${oneoff.admin.seed.password}")
    private String adminPassword;

    @Test
    void adminUploadValidComponentSucceedsAndStoresUuidFiles() throws Exception {
        String adminToken = login(adminEmail, adminPassword, "10.1.0.1");
        byte[] zipBytes = validZipBytes();
        byte[] pngBytes = validPngBytes(1000, 500);

        MvcResult uploadRes = mockMvc.perform(multipart("/api/admin/components")
                .file(metadataPart("Glass Navbar"))
                .file(new MockMultipartFile("zip", "navbar.zip", "application/zip", zipBytes))
                .file(new MockMultipartFile("image", "preview.png", MediaType.IMAGE_PNG_VALUE, pngBytes))
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.title").value("Glass Navbar"))
            .andExpect(jsonPath("$.status").value("UPCOMING"))
            .andReturn();

        UUID componentId = UUID.fromString(objectMapper.readTree(uploadRes.getResponse().getContentAsString()).get("id").asText());
        Component saved = componentRepository.findById(componentId).orElseThrow();

        assertThat(saved.getSourceZipPath()).doesNotContain("navbar.zip").endsWith(".zip");
        assertThat(saved.getOriginalImagePath()).doesNotContain("preview.png").endsWith(".png");
        assertThat(Files.exists(storageService.getPrivateRoot().resolve(saved.getSourceZipPath()))).isTrue();
        assertThat(Files.exists(storageService.getPrivateRoot().resolve(saved.getOriginalImagePath()))).isTrue();
        assertThat(Files.exists(storageService.getPublicPreviewRoot().resolve(saved.getPreviewPath()))).isTrue();
        assertThat(saved.getSourceSha256()).hasSize(64);
    }

    @Test
    void memberUploadReturns403AndAnonymousReturns401() throws Exception {
        MockMultipartFile meta = metadataPart("Forbidden Card");
        MockMultipartFile zip = new MockMultipartFile("zip", "card.zip", "application/zip", validZipBytes());
        MockMultipartFile img = new MockMultipartFile("image", "card.png", MediaType.IMAGE_PNG_VALUE, validPngBytes(400, 300));

        mockMvc.perform(multipart("/api/admin/components").file(meta).file(zip).file(img))
            .andExpect(status().isUnauthorized());

        String memberToken = registerAndLoginMember("10.1.0.2");
        mockMvc.perform(multipart("/api/admin/components").file(meta).file(zip).file(img)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + memberToken))
            .andExpect(status().isForbidden());
    }

    @Test
    void publicListAndDetailNeverLeakInternalPathsOrSha256() throws Exception {
        Component saved = uploadAsAdmin("Leak Check", "10.1.0.3");
        // While UPCOMING, previewUrl/description/tags are omitted for non-admins
        mockMvc.perform(get("/api/components/" + saved.getId()))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.previewUrl").doesNotExist())
            .andExpect(jsonPath("$.description").doesNotExist())
            .andExpect(jsonPath("$.tags").doesNotExist());

        saved.markAvailable();
        saved.scheduleDrop(java.time.Instant.now().minusSeconds(60));
        componentRepository.save(saved);

        MvcResult detailRes = mockMvc.perform(get("/api/components/" + saved.getId()))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.previewUrl").value("/api/components/" + saved.getId() + "/preview"))
            .andReturn();
        assertThat(detailRes.getResponse().getContentAsString())
            .doesNotContain(saved.getSourceZipPath())
            .doesNotContain(saved.getOriginalImagePath())
            .doesNotContain(saved.getPreviewPath())
            .doesNotContain(saved.getSourceSha256())
            .doesNotContain("sourcePath");

        MvcResult listRes = mockMvc.perform(get("/api/components"))
            .andExpect(status().isOk())
            .andReturn();
        assertThat(listRes.getResponse().getContentAsString())
            .doesNotContain(saved.getSourceZipPath())
            .doesNotContain(saved.getOriginalImagePath())
            .doesNotContain(saved.getPreviewPath())
            .doesNotContain(saved.getSourceSha256());
    }

    @Test
    void previewEndpointNeverServesPrivateRootOrPathParameterAttack() throws Exception {
        byte[] origPng = validPngBytes(900, 450);
        Component saved = uploadAsAdminWithPng("Preview Check", origPng, "10.1.0.4");
        // While UPCOMING, public preview endpoint returns 404
        mockMvc.perform(get("/api/components/" + saved.getId() + "/preview"))
            .andExpect(status().isNotFound());

        saved.markAvailable();
        saved.scheduleDrop(java.time.Instant.now().minusSeconds(60));
        componentRepository.save(saved);

        byte[] previewBytes = mockMvc.perform(get("/api/components/" + saved.getId() + "/preview?path=../private/secret.zip"))
            .andExpect(status().isOk())
            .andExpect(content().contentType(MediaType.IMAGE_JPEG))
            .andReturn().getResponse().getContentAsByteArray();
        assertThat(previewBytes).isNotEqualTo(origPng);
    }

    @Test
    void privateRootEndpointsAreUnreachable() throws Exception {
        Component saved = uploadAsAdmin("Private Root Check", "10.1.0.5");
        mockMvc.perform(get("/api/private/" + saved.getSourceZipPath()))
            .andExpect(status().isUnauthorized());
    }

    @Test
    void publicListClampsPageSizeToMax50() throws Exception {
        mockMvc.perform(get("/api/components?size=200"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.size").value(50));
    }

    private Component uploadAsAdmin(String title, String ip) throws Exception {
        return uploadAsAdminWithPng(title, validPngBytes(600, 400), ip);
    }

    private Component uploadAsAdminWithPng(String title, byte[] pngBytes, String ip) throws Exception {
        String adminToken = login(adminEmail, adminPassword, ip);
        MvcResult res = mockMvc.perform(multipart("/api/admin/components")
                .file(metadataPart(title))
                .file(new MockMultipartFile("zip", "comp.zip", "application/zip", validZipBytes()))
                .file(new MockMultipartFile("image", "comp.png", MediaType.IMAGE_PNG_VALUE, pngBytes))
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
            .andExpect(status().isCreated())
            .andReturn();
        UUID id = UUID.fromString(objectMapper.readTree(res.getResponse().getContentAsString()).get("id").asText());
        return componentRepository.findById(id).orElseThrow();
    }

    private static MockMultipartFile metadataPart(String title) {
        return new MockMultipartFile(
            "metadata",
            "metadata.json",
            MediaType.APPLICATION_JSON_VALUE,
            """
            {"title":"%s","description":"Responsive UI component","tags":["ui"],"category":"navbar"}
            """.formatted(title).getBytes(StandardCharsets.UTF_8)
        );
    }

    private String registerAndLoginMember(String ip) throws Exception {
        String email = "m3_" + UUID.randomUUID() + "@example.com";
        String handle = "m3_" + UUID.randomUUID().toString().substring(0, 8);
        mockMvc.perform(post("/api/auth/register")
                .with(req -> { req.setRemoteAddr(ip); return req; })
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"%s\",\"handle\":\"%s\",\"password\":\"StrongPassword123!\"}".formatted(email, handle)))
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
