package com.oneoff.storage;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.oneoff.storage.ImagePreviewProcessor.ProcessedImage;
import com.oneoff.storage.ZipValidator.InvalidUploadException;
import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;

class ImagePreviewProcessorTest {

    private final ImagePreviewProcessor processor = new ImagePreviewProcessor(
        5 * 1024 * 1024,
        2000,
        2000,
        4_000_000L,
        800,
        0.75f,
        "ONEOFF TEST",
        0.45f
    );

    @Test
    void rejectsFakeImageWithPngExtension() {
        byte[] fake = "not a png at all".getBytes(StandardCharsets.UTF_8);
        assertThatThrownBy(() -> processor.process(new ByteArrayInputStream(fake)))
            .isInstanceOf(InvalidUploadException.class)
            .hasMessageContaining("magic bytes");
    }

    @Test
    void rejectsGifAndWebpImages() {
        byte[] gif = "GIF89a\u0001\u0000\u0001\u0000\u0000\u0000\u0000;".getBytes(StandardCharsets.ISO_8859_1);
        assertThatThrownBy(() -> processor.process(new ByteArrayInputStream(gif)))
            .isInstanceOf(InvalidUploadException.class)
            .hasMessageContaining("magic bytes");

        byte[] webp = "RIFF\u0010\u0000\u0000\u0000WEBPVP8 ".getBytes(StandardCharsets.ISO_8859_1);
        assertThatThrownBy(() -> processor.process(new ByteArrayInputStream(webp)))
            .isInstanceOf(InvalidUploadException.class)
            .hasMessageContaining("magic bytes");
    }

    @Test
    void stripsExifMetadataFromJpeg() throws Exception {
        BufferedImage img = new BufferedImage(400, 300, BufferedImage.TYPE_INT_RGB);
        ByteArrayOutputStream rawJpeg = new ByteArrayOutputStream();
        ImageIO.write(img, "jpeg", rawJpeg);
        byte[] orig = rawJpeg.toByteArray();

        // Inject a JPEG COM/APP1-like metadata segment ("SecretCameraSerial123") right after SOI (FF D8)
        byte[] markerPayload = "SecretCameraSerial123".getBytes(StandardCharsets.US_ASCII);
        ByteArrayOutputStream withMeta = new ByteArrayOutputStream();
        withMeta.write(orig, 0, 2); // FF D8
        withMeta.write(0xFF);
        withMeta.write(0xFE); // COM marker
        int len = markerPayload.length + 2;
        withMeta.write((len >> 8) & 0xFF);
        withMeta.write(len & 0xFF);
        withMeta.write(markerPayload);
        withMeta.write(orig, 2, orig.length - 2);

        ProcessedImage processed = processor.process(new ByteArrayInputStream(withMeta.toByteArray()));
        String outputAscii = new String(processed.previewJpegBytes(), StandardCharsets.ISO_8859_1);
        assertThat(outputAscii).doesNotContain("SecretCameraSerial123");
    }

    @Test
    void rejectsOversizedPixelDimensionsBeforeFullDecode() throws Exception {
        byte[] hugePng = createSolidPng(2500, 100);
        assertThatThrownBy(() -> processor.process(new ByteArrayInputStream(hugePng)))
            .isInstanceOf(InvalidUploadException.class)
            .hasMessageContaining("dimensions");
    }

    @Test
    void resizesToMax800DiffersFromOriginalAndBurnsWatermarkPixels() throws Exception {
        byte[] originalPng = createSolidPng(1200, 600);
        ProcessedImage result = processor.process(new ByteArrayInputStream(originalPng));

        assertThat(result.originalExtension()).isEqualTo(".png");
        assertThat(result.previewWidth()).isEqualTo(800);
        assertThat(result.previewHeight()).isEqualTo(400);
        assertThat(result.previewJpegBytes()).isNotEqualTo(originalPng);

        // Compare pixel variance in the watermarked preview against a flat un-watermarked resize
        BufferedImage decodedPreview = ImageIO.read(new ByteArrayInputStream(result.previewJpegBytes()));
        assertThat(decodedPreview.getWidth()).isEqualTo(800);
        assertThat(decodedPreview.getHeight()).isEqualTo(400);

        int differingPixels = 0;
        for (int y = 0; y < decodedPreview.getHeight(); y += 4) {
            for (int x = 0; x < decodedPreview.getWidth(); x += 4) {
                int rgb = decodedPreview.getRGB(x, y);
                int r = (rgb >> 16) & 0xFF;
                // Original was dark blue (20, 40, 120); watermark text is light gray (220,220,220)
                if (r > 40) {
                    differingPixels++;
                }
            }
        }
        assertThat(differingPixels).isGreaterThan(50);
    }

    private static byte[] createSolidPng(int width, int height) throws Exception {
        BufferedImage img = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = img.createGraphics();
        g.setColor(new Color(20, 40, 120));
        g.fillRect(0, 0, width, height);
        g.dispose();
        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        ImageIO.write(img, "png", baos);
        return baos.toByteArray();
    }
}
