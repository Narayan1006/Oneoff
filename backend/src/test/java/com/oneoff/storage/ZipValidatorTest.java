package com.oneoff.storage;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.oneoff.storage.ZipValidator.InvalidUploadException;
import com.oneoff.storage.ZipValidator.ValidatedZip;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import org.junit.jupiter.api.Test;

class ZipValidatorTest {

    private final ZipValidator validator = new ZipValidator(
        1024 * 1024, // 1 MB compressed
        10,          // max 10 entries
        100 * 1024,  // 100 KB per entry
        200 * 1024,  // 200 KB total
        50.0         // max 50x ratio
    );

    @Test
    void acceptsValidReactComponentZipAndComputesSha256() throws Exception {
        byte[] zip = buildZip(
            entry("Button.jsx", "export function Button() { return <button className=\"px-4\">Hi</button>; }"),
            entry("README.md", "# Button"),
            entry("styles.css", ".btn { color: red; }")
        );

        ValidatedZip result = validator.validate(new ByteArrayInputStream(zip));
        assertThat(result.sha256()).hasSize(64);
        assertThat(result.entryCount()).isEqualTo(3);
        assertThat(result.totalUncompressedBytes()).isGreaterThan(0);
    }

    @Test
    void rejectsZipSlipAndBackslashesAndAbsolutePaths() throws Exception {
        byte[] traversal = buildZip(entry("../evil.jsx", "evil"));
        assertThatThrownBy(() -> validator.validate(new ByteArrayInputStream(traversal)))
            .isInstanceOf(InvalidUploadException.class)
            .hasMessageContaining("traversal");

        byte[] backslash = buildZip(entry("src\\Button.jsx", "evil"));
        assertThatThrownBy(() -> validator.validate(new ByteArrayInputStream(backslash)))
            .isInstanceOf(InvalidUploadException.class)
            .hasMessageContaining("backslashes");

        byte[] abs = buildZip(entry("/etc/passwd.jsx", "evil"));
        assertThatThrownBy(() -> validator.validate(new ByteArrayInputStream(abs)))
            .isInstanceOf(InvalidUploadException.class)
            .hasMessageContaining("absolute");
    }

    @Test
    void rejectsDisallowedExtensionsNodeModulesHiddenFilesAndNestedArchives() throws Exception {
        byte[] exe = buildZip(entry("Button.jsx", "ok"), entry("run.exe", "bad"));
        assertThatThrownBy(() -> validator.validate(new ByteArrayInputStream(exe)))
            .isInstanceOf(InvalidUploadException.class)
            .hasMessageContaining("disallowed");

        byte[] nested = buildZip(entry("Button.jsx", "ok"), entry("inner.zip", "bad"));
        assertThatThrownBy(() -> validator.validate(new ByteArrayInputStream(nested)))
            .isInstanceOf(InvalidUploadException.class)
            .hasMessageContaining("disallowed");

        byte[] nodeModules = buildZip(entry("node_modules/pkg/index.js", "bad"), entry("Button.jsx", "ok"));
        assertThatThrownBy(() -> validator.validate(new ByteArrayInputStream(nodeModules)))
            .isInstanceOf(InvalidUploadException.class)
            .hasMessageContaining("node_modules");

        byte[] hidden = buildZip(entry(".env", "SECRET=1"), entry("Button.jsx", "ok"));
        assertThatThrownBy(() -> validator.validate(new ByteArrayInputStream(hidden)))
            .isInstanceOf(InvalidUploadException.class)
            .hasMessageContaining("hidden");
    }

    @Test
    void rejectsZipBombByActualReadBytesAndRatio() throws Exception {
        // 150 KB of zeros compresses to <1 KB (ratio > 150x, and exceeds 100 KB per-entry cap)
        byte[] zeros = new byte[150 * 1024];
        byte[] bomb = buildRawZip("Big.jsx", zeros);

        assertThatThrownBy(() -> validator.validate(new ByteArrayInputStream(bomb)))
            .isInstanceOf(InvalidUploadException.class);
    }

    @Test
    void rejectsDeclaredSmallButActuallyLargeEntry() throws Exception {
        byte[] payload = new byte[120 * 1024];
        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        try (ZipOutputStream zos = new ZipOutputStream(baos)) {
            ZipEntry entry = new ZipEntry("SpoofedSize.jsx");
            entry.setSize(10); // Declared tiny in header
            zos.putNextEntry(entry);
            zos.write(payload);
            zos.closeEntry();
        }
        byte[] spoofed = baos.toByteArray();

        assertThatThrownBy(() -> validator.validate(new ByteArrayInputStream(spoofed)))
            .isInstanceOf(InvalidUploadException.class)
            .hasMessageContaining("uncompressed size");
    }

    @Test
    void rejectsEncryptedZipEntry() {
        // Minimal local file header with general-purpose bit 0 (encrypted) set (0x01 0x00)
        byte[] encryptedHeader = new byte[] {
            0x50, 0x4B, 0x03, 0x04, // signature
            0x14, 0x00,             // version
            0x01, 0x00,             // flags: bit 0 = encrypted
            0x08, 0x00,             // deflate
            0x00, 0x00, 0x00, 0x00, // mod time/date
            0x00, 0x00, 0x00, 0x00, // crc
            0x00, 0x00, 0x00, 0x00, // comp size
            0x00, 0x00, 0x00, 0x00, // uncomp size
            0x07, 0x00, 0x00, 0x00, // name len 7, extra len 0
            'A', '.', 'j', 's', 'x', 0x00, 0x00
        };

        assertThatThrownBy(() -> validator.validate(new ByteArrayInputStream(encryptedHeader)))
            .isInstanceOf(InvalidUploadException.class);
    }

    @Test
    void rejectsTooManyEntriesAndMissingJsx() throws Exception {
        ZipEntrySpec[] many = new ZipEntrySpec[11];
        for (int i = 0; i < 11; i++) {
            many[i] = entry("File" + i + ".jsx", "export const x = " + i + ";");
        }
        byte[] tooMany = buildZip(many);
        assertThatThrownBy(() -> validator.validate(new ByteArrayInputStream(tooMany)))
            .isInstanceOf(InvalidUploadException.class)
            .hasMessageContaining("entry count");

        byte[] noJsx = buildZip(entry("README.md", "# Only readme"));
        assertThatThrownBy(() -> validator.validate(new ByteArrayInputStream(noJsx)))
            .isInstanceOf(InvalidUploadException.class)
            .hasMessageContaining(".jsx");
    }

    private record ZipEntrySpec(String name, byte[] data) {}

    private static ZipEntrySpec entry(String name, String content) {
        return new ZipEntrySpec(name, content.getBytes(StandardCharsets.UTF_8));
    }

    private static byte[] buildZip(ZipEntrySpec... specs) throws IOException {
        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        try (ZipOutputStream zos = new ZipOutputStream(baos)) {
            for (ZipEntrySpec s : specs) {
                zos.putNextEntry(new ZipEntry(s.name()));
                zos.write(s.data());
                zos.closeEntry();
            }
        }
        return baos.toByteArray();
    }

    private static byte[] buildRawZip(String name, byte[] data) throws IOException {
        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        try (ZipOutputStream zos = new ZipOutputStream(baos)) {
            zos.putNextEntry(new ZipEntry(name));
            zos.write(data);
            zos.closeEntry();
        }
        return baos.toByteArray();
    }
}
