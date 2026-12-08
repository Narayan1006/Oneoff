package com.oneoff.storage;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

@Service
public class StorageService {

    private final Path privateRoot;
    private final Path privateDeliveriesRoot;
    private final Path publicPreviewRoot;

    public StorageService(
        @Value("${oneoff.storage.private-root}") String privateRootDir,
        @Value("${oneoff.storage.public-preview-root}") String publicPreviewRootDir
    ) throws IOException {
        this.privateRoot = Path.of(privateRootDir).toAbsolutePath().normalize();
        this.privateDeliveriesRoot = this.privateRoot.resolve("deliveries").normalize();
        this.publicPreviewRoot = Path.of(publicPreviewRootDir).toAbsolutePath().normalize();
        Files.createDirectories(this.privateRoot);
        Files.createDirectories(this.privateDeliveriesRoot);
        Files.createDirectories(this.publicPreviewRoot);
    }

    public String savePrivateFile(byte[] bytes, String extension) throws IOException {
        String key = UUID.randomUUID() + extension;
        Path target = resolveSafe(privateRoot, key);
        Files.write(target, bytes);
        return key;
    }

    public String savePublicPreview(byte[] bytes, String extension) throws IOException {
        String key = UUID.randomUUID() + extension;
        Path target = resolveSafe(publicPreviewRoot, key);
        Files.write(target, bytes);
        return key;
    }

    public byte[] readPublicPreview(String key) throws IOException {
        Path target = resolveSafe(publicPreviewRoot, key);
        if (!Files.exists(target) || !Files.isRegularFile(target)) {
            throw new IllegalArgumentException("Preview file not found.");
        }
        return Files.readAllBytes(target);
    }

    public boolean deletePrivateFile(String key) {
        if (key == null || key.isBlank()) return false;
        try {
            return Files.deleteIfExists(resolveSafe(privateRoot, key));
        } catch (IOException | IllegalArgumentException ex) {
            return false;
        }
    }

    public boolean deletePublicPreview(String key) {
        if (key == null || key.isBlank()) return false;
        try {
            return Files.deleteIfExists(resolveSafe(publicPreviewRoot, key));
        } catch (IOException | IllegalArgumentException ex) {
            return false;
        }
    }

    public Path resolveSafe(Path root, String relativeKey) {
        if (relativeKey == null || relativeKey.isBlank() || relativeKey.contains("..")
            || relativeKey.contains("/") || relativeKey.contains("\\")) {
            throw new IllegalArgumentException("Invalid storage key.");
        }
        Path resolved = root.resolve(relativeKey).normalize();
        if (!resolved.startsWith(root)) {
            throw new IllegalArgumentException("Path escapes storage root.");
        }
        return resolved;
    }

    /**
     * Resolves a delivery key stored as either {@code deliveries/<filename>} (current layout)
     * or {@code <filename>} (legacy root layout) while preventing path traversal.
     */
    public Path resolveDeliverySafe(String key) {
        if (key != null && key.startsWith("deliveries/")) {
            String filename = key.substring("deliveries/".length());
            return resolveSafe(privateDeliveriesRoot, filename);
        }
        return resolveSafe(privateRoot, key);
    }

    public Path getPrivateRoot() {
        return privateRoot;
    }

    public Path getPrivateDeliveriesRoot() {
        return privateDeliveriesRoot;
    }

    public Path getPublicPreviewRoot() {
        return publicPreviewRoot;
    }
}
