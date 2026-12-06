package com.oneoff.storage;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.nio.file.Path;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class StorageServiceTest {

    @TempDir
    Path tempDir;

    @Test
    void rootsAreAbsoluteAndNormalized() throws Exception {
        Path nonNormalizedPriv = tempDir.resolve("sub/../private");
        Path nonNormalizedPub = tempDir.resolve("sub/../public");
        StorageService storage = new StorageService(nonNormalizedPriv.toString(), nonNormalizedPub.toString());

        assertThat(storage.getPrivateRoot()).isAbsolute().isNormalized();
        assertThat(storage.getPublicPreviewRoot()).isAbsolute().isNormalized();
    }

    @Test
    void rejectsPathTraversalAttempts() throws Exception {
        StorageService storage = new StorageService(tempDir.resolve("priv").toString(), tempDir.resolve("pub").toString());

        assertThatThrownBy(() -> storage.resolveSafe(storage.getPublicPreviewRoot(), "../priv/secret.zip"))
            .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> storage.resolveSafe(storage.getPublicPreviewRoot(), "/etc/passwd"))
            .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> storage.resolveSafe(storage.getPublicPreviewRoot(), "a\\b.jpg"))
            .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void savedFilenamesAreServerGeneratedUuidsIgnoringUserFilename() throws Exception {
        StorageService storage = new StorageService(tempDir.resolve("priv").toString(), tempDir.resolve("pub").toString());
        String key1 = storage.savePrivateFile("zipdata".getBytes(), ".zip");
        String key2 = storage.savePublicPreview("jpgdata".getBytes(), ".jpg");

        assertThat(key1).matches("^[0-9a-f-]{36}\\.zip$");
        assertThat(key2).matches("^[0-9a-f-]{36}\\.jpg$");
    }
}
