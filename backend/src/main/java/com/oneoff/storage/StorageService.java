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
    private final Path publicPreviewRoot;

    public StorageService(
        @Value("${oneoff.storage.private-root}") String privateRootDir,
        @Value("${oneoff.storage.public-preview-root}") String publicPreviewRootDir
    ) throws IOException {
        this.privateRoot = Path.of(privateRootDir).toAbsolutePath().normalize();
        this.publicPreviewRoot = Path.of(publicPreviewRootDir).toAbsolutePath().normalize();
        Files.createDirectories(this.privateRoot);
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

    public Path getPrivateRoot() {
        return privateRoot;
    }

    public Path getPublicPreviewRoot() {
        return publicPreviewRoot;
    }
}
