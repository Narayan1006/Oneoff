package com.oneoff.storage;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.Set;
import java.util.zip.ZipEntry;
import java.util.zip.ZipException;
import java.util.zip.ZipInputStream;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

@Service
public class ZipValidator {

    public static class InvalidUploadException extends RuntimeException {
        public InvalidUploadException(String message) { super(message); }
    }

    public record ValidatedZip(String sha256, int entryCount, long totalUncompressedBytes) {}

    private static final Set<String> ALLOWED_EXTENSIONS = Set.of(".jsx", ".js", ".css", ".json", ".md", ".txt");

    private final long maxCompressedBytes;
    private final int maxEntries;
    private final long maxEntryUncompressedBytes;
    private final long maxTotalUncompressedBytes;
    private final double maxCompressionRatio;

    public ZipValidator(
        @Value("${oneoff.upload.zip.max-compressed-bytes:5242880}") long maxCompressedBytes,
        @Value("${oneoff.upload.zip.max-entries:50}") int maxEntries,
        @Value("${oneoff.upload.zip.max-entry-bytes:1048576}") long maxEntryUncompressedBytes,
        @Value("${oneoff.upload.zip.max-total-bytes:5242880}") long maxTotalUncompressedBytes,
        @Value("${oneoff.upload.zip.max-compression-ratio:50.0}") double maxCompressionRatio
    ) {
        this.maxCompressedBytes = maxCompressedBytes;
        this.maxEntries = maxEntries;
        this.maxEntryUncompressedBytes = maxEntryUncompressedBytes;
        this.maxTotalUncompressedBytes = maxTotalUncompressedBytes;
        this.maxCompressionRatio = maxCompressionRatio;
    }

    public ValidatedZip validate(InputStream rawStream) {
        byte[] zipBytes = readCappedCompressed(rawStream);
        if (zipBytes.length < 4 || zipBytes[0] != 0x50 || zipBytes[1] != 0x4B) {
            throw new InvalidUploadException("Uploaded file is not a valid zip archive.");
        }

        int entryCount = 0;
        long totalRead = 0;
        boolean hasJsx = false;
        byte[] buffer = new byte[8192];

        try (ZipInputStream zis = new ZipInputStream(new ByteArrayInputStream(zipBytes))) {
            ZipEntry entry;
            while ((entry = zis.getNextEntry()) != null) {
                entryCount++;
                if (entryCount > maxEntries) {
                    throw new InvalidUploadException("Zip archive exceeds maximum entry count.");
                }

                String name = entry.getName();
                validateEntryPath(name);

                if (entry.isDirectory()) {
                    continue;
                }

                String lower = name.toLowerCase();
                if (!hasAllowedExtension(lower)) {
                    throw new InvalidUploadException("Zip contains a disallowed file extension.");
                }
                if (lower.endsWith(".jsx")) {
                    hasJsx = true;
                }

                long entryRead = 0;
                int n;
                while ((n = zis.read(buffer)) != -1) {
                    entryRead += n;
                    totalRead += n;
                    if (entryRead > maxEntryUncompressedBytes) {
                        throw new InvalidUploadException("Zip entry exceeds maximum uncompressed size.");
                    }
                    if (totalRead > maxTotalUncompressedBytes) {
                        throw new InvalidUploadException("Zip archive exceeds total uncompressed size limit.");
                    }
                }
            }
        } catch (ZipException ex) {
            throw new InvalidUploadException("Zip archive is malformed or encrypted.");
        } catch (IOException ex) {
            throw new InvalidUploadException("Failed to read zip archive.");
        }

        if (!hasJsx) {
            throw new InvalidUploadException("Zip archive must contain at least one .jsx file.");
        }
        double ratio = (double) totalRead / Math.max(1, zipBytes.length);
        if (ratio > maxCompressionRatio) {
            throw new InvalidUploadException("Zip compression ratio exceeds safety limit.");
        }

        return new ValidatedZip(sha256Hex(zipBytes), entryCount, totalRead);
    }

    private byte[] readCappedCompressed(InputStream rawStream) {
        try {
            byte[] buf = new byte[8192];
            java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
            long total = 0;
            int n;
            while ((n = rawStream.read(buf)) != -1) {
                total += n;
                if (total > maxCompressedBytes) {
                    throw new InvalidUploadException("Zip file exceeds maximum compressed size.");
                }
                out.write(buf, 0, n);
            }
            return out.toByteArray();
        } catch (IOException ex) {
            throw new InvalidUploadException("Failed to read uploaded zip.");
        }
    }

    private void validateEntryPath(String name) {
        if (name == null || name.isBlank()) {
            throw new InvalidUploadException("Zip contains an empty entry name.");
        }
        if (name.contains("\\")) {
            throw new InvalidUploadException("Zip entry contains backslashes.");
        }
        if (name.startsWith("/") || (name.length() >= 2 && Character.isLetter(name.charAt(0)) && name.charAt(1) == ':')) {
            throw new InvalidUploadException("Zip entry uses an absolute path.");
        }
        String[] segments = name.split("/");
        for (String seg : segments) {
            if (seg.isEmpty()) {
                continue;
            }
            if ("..".equals(seg) || ".".equals(seg)) {
                throw new InvalidUploadException("Zip entry contains path traversal.");
            }
            if (seg.startsWith(".")) {
                throw new InvalidUploadException("Zip entry contains hidden files or directories.");
            }
            if ("node_modules".equalsIgnoreCase(seg)) {
                throw new InvalidUploadException("Zip archive must not contain node_modules.");
            }
        }
    }

    private boolean hasAllowedExtension(String lowerName) {
        for (String ext : ALLOWED_EXTENSIONS) {
            if (lowerName.endsWith(ext)) {
                return true;
            }
        }
        return false;
    }

    private String sha256Hex(byte[] bytes) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            return HexFormat.of().formatHex(md.digest(bytes));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 unavailable", e);
        }
    }
}
