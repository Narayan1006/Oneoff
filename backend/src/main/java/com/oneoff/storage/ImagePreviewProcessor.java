package com.oneoff.storage;

import com.oneoff.storage.ZipValidator.InvalidUploadException;
import java.awt.AlphaComposite;
import java.awt.Color;
import java.awt.Font;
import java.awt.FontMetrics;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.geom.AffineTransform;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.Iterator;
import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import javax.imageio.ImageWriteParam;
import javax.imageio.ImageWriter;
import javax.imageio.stream.ImageInputStream;
import javax.imageio.stream.ImageOutputStream;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

@Service
public class ImagePreviewProcessor {

    public record ProcessedImage(byte[] originalBytes, String originalExtension, byte[] previewJpegBytes, int previewWidth, int previewHeight) {}

    private final long maxFileBytes;
    private final int maxInputWidth;
    private final int maxInputHeight;
    private final long maxInputPixels;
    private final int previewMaxWidth;
    private final float jpegQuality;
    private final String watermarkText;
    private final float watermarkOpacity;
    private final float watermarkDarkOpacity;
    private final double watermarkAngleDegrees;
    private final int watermarkOffsetPx;
    private final int watermarkStepXGap;
    private final int watermarkStepYMultiplier;

    public ImagePreviewProcessor(
        long maxFileBytes,
        int maxInputWidth,
        int maxInputHeight,
        long maxInputPixels,
        int previewMaxWidth,
        float jpegQuality,
        String watermarkText,
        float watermarkOpacity
    ) {
        this(maxFileBytes, maxInputWidth, maxInputHeight, maxInputPixels, previewMaxWidth, jpegQuality,
            watermarkText, watermarkOpacity, 0.21f, -30.0, 2, 60, 3);
    }

    @Autowired
    public ImagePreviewProcessor(
        @Value("${oneoff.upload.image.max-bytes:5242880}") long maxFileBytes,
        @Value("${oneoff.upload.image.max-width:4096}") int maxInputWidth,
        @Value("${oneoff.upload.image.max-height:4096}") int maxInputHeight,
        @Value("${oneoff.upload.image.max-pixels:16777216}") long maxInputPixels,
        @Value("${oneoff.upload.image.preview-max-width:800}") int previewMaxWidth,
        @Value("${oneoff.upload.image.jpeg-quality:0.75}") float jpegQuality,
        @Value("${oneoff.watermark.text:ONEOFF PREVIEW}") String watermarkText,
        @Value("${oneoff.watermark.opacity:0.24}") float watermarkOpacity,
        @Value("${oneoff.watermark.dark-opacity:0.21}") float watermarkDarkOpacity,
        @Value("${oneoff.watermark.angle-degrees:-30}") double watermarkAngleDegrees,
        @Value("${oneoff.watermark.offset-px:2}") int watermarkOffsetPx,
        @Value("${oneoff.watermark.step-x-gap:60}") int watermarkStepXGap,
        @Value("${oneoff.watermark.step-y-multiplier:3}") int watermarkStepYMultiplier
    ) {
        if (watermarkText == null || watermarkText.isBlank()) {
            throw new IllegalArgumentException("oneoff.watermark.text must not be blank");
        }
        this.maxFileBytes = maxFileBytes;
        this.maxInputWidth = maxInputWidth;
        this.maxInputHeight = maxInputHeight;
        this.maxInputPixels = maxInputPixels;
        this.previewMaxWidth = previewMaxWidth;
        this.jpegQuality = jpegQuality;
        this.watermarkText = watermarkText;
        this.watermarkOpacity = Math.clamp(watermarkOpacity, 0.05f, 0.9f);
        this.watermarkDarkOpacity = Math.clamp(watermarkDarkOpacity, 0.05f, 0.9f);
        this.watermarkAngleDegrees = Math.clamp(watermarkAngleDegrees, -85.0, 85.0);
        this.watermarkOffsetPx = Math.clamp(watermarkOffsetPx, 1, 6);
        this.watermarkStepXGap = Math.clamp(watermarkStepXGap, 20, 400);
        this.watermarkStepYMultiplier = Math.clamp(watermarkStepYMultiplier, 2, 10);
    }

    public ProcessedImage process(InputStream rawStream) {
        byte[] bytes = readCappedBytes(rawStream);
        String originalExt = detectMagicExtension(bytes);

        try (ImageInputStream iis = ImageIO.createImageInputStream(new ByteArrayInputStream(bytes))) {
            Iterator<ImageReader> readers = ImageIO.getImageReaders(iis);
            if (!readers.hasNext()) {
                throw new InvalidUploadException("Unsupported or corrupted image file.");
            }
            ImageReader reader = readers.next();
            try {
                String format = reader.getFormatName().toLowerCase();
                if (!format.equals("png") && !format.equals("jpeg") && !format.equals("jpg")) {
                    throw new InvalidUploadException("Only PNG and JPEG images are allowed.");
                }
                reader.setInput(iis, true, true);
                int width = reader.getWidth(0);
                int height = reader.getHeight(0);
                if (width <= 0 || height <= 0 || width > maxInputWidth || height > maxInputHeight
                    || (long) width * height > maxInputPixels) {
                    throw new InvalidUploadException("Image dimensions exceed allowed limits.");
                }

                BufferedImage source = reader.read(0);
                if (source == null) {
                    throw new InvalidUploadException("Failed to decode image.");
                }

                BufferedImage resized = resizeToMaxWidth(source);
                burnDiagonalWatermark(resized);
                byte[] jpegBytes = encodeJpeg(resized);
                return new ProcessedImage(bytes, originalExt, jpegBytes, resized.getWidth(), resized.getHeight());
            } finally {
                reader.dispose();
            }
        } catch (InvalidUploadException ex) {
            throw ex;
        } catch (IOException ex) {
            throw new InvalidUploadException("Failed to process image.");
        }
    }

    BufferedImage resizeToMaxWidth(BufferedImage src) {
        int targetW = Math.min(src.getWidth(), previewMaxWidth);
        int targetH = Math.max(1, (int) Math.round((double) src.getHeight() * targetW / src.getWidth()));
        BufferedImage out = new BufferedImage(targetW, targetH, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = out.createGraphics();
        try {
            g.setColor(Color.WHITE);
            g.fillRect(0, 0, targetW, targetH);
            g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BILINEAR);
            g.drawImage(src, 0, 0, targetW, targetH, null);
        } finally {
            g.dispose();
        }
        return out;
    }

    void burnDiagonalWatermark(BufferedImage image) {
        Graphics2D g = image.createGraphics();
        try {
            g.setRenderingHint(RenderingHints.KEY_TEXT_ANTIALIASING, RenderingHints.VALUE_TEXT_ANTIALIAS_ON);
            int fontSize = Math.max(16, image.getWidth() / 22);
            g.setFont(new Font(Font.SANS_SERIF, Font.BOLD, fontSize));

            FontMetrics fm = g.getFontMetrics();
            int textW = Math.max(80, fm.stringWidth(watermarkText));
            int stepX = textW + watermarkStepXGap;
            int stepY = fontSize * watermarkStepYMultiplier;

            AffineTransform orig = g.getTransform();
            g.rotate(Math.toRadians(watermarkAngleDegrees), image.getWidth() / 2.0, image.getHeight() / 2.0);

            // Pass 1: dark shadow pass offset by watermarkOffsetPx so text stays legible on white/cream
            g.setComposite(AlphaComposite.getInstance(AlphaComposite.SRC_OVER, watermarkDarkOpacity));
            g.setColor(new Color(30, 30, 30));
            drawTiledText(g, image.getWidth(), image.getHeight(), stepX, stepY, watermarkOffsetPx, watermarkOffsetPx);

            // Pass 2: light pass so text stays legible on dark and saturated backgrounds
            g.setComposite(AlphaComposite.getInstance(AlphaComposite.SRC_OVER, watermarkOpacity));
            g.setColor(new Color(220, 220, 220));
            drawTiledText(g, image.getWidth(), image.getHeight(), stepX, stepY, 0, 0);

            g.setTransform(orig);
        } finally {
            g.dispose();
        }
    }

    private void drawTiledText(Graphics2D g, int width, int height, int stepX, int stepY, int dx, int dy) {
        for (int y = -height; y < height * 2; y += stepY) {
            for (int x = -width; x < width * 2; x += stepX) {
                g.drawString(watermarkText, x + dx, y + dy);
            }
        }
    }

    byte[] encodeJpeg(BufferedImage image) throws IOException {
        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        Iterator<ImageWriter> writers = ImageIO.getImageWritersByFormatName("jpeg");
        ImageWriter writer = writers.next();
        try (ImageOutputStream ios = ImageIO.createImageOutputStream(baos)) {
            writer.setOutput(ios);
            ImageWriteParam param = writer.getDefaultWriteParam();
            param.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
            param.setCompressionQuality(jpegQuality);
            writer.write(null, new IIOImage(image, null, null), param);
        } finally {
            writer.dispose();
        }
        return baos.toByteArray();
    }

    private byte[] readCappedBytes(InputStream rawStream) {
        try {
            byte[] buf = new byte[8192];
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            long total = 0;
            int n;
            while ((n = rawStream.read(buf)) != -1) {
                total += n;
                if (total > maxFileBytes) {
                    throw new InvalidUploadException("Image file exceeds maximum allowed size.");
                }
                out.write(buf, 0, n);
            }
            return out.toByteArray();
        } catch (IOException ex) {
            throw new InvalidUploadException("Failed to read uploaded image.");
        }
    }

    private String detectMagicExtension(byte[] b) {
        if (b.length >= 8 && b[0] == (byte) 0x89 && b[1] == 0x50 && b[2] == 0x4E && b[3] == 0x47
            && b[4] == 0x0D && b[5] == 0x0A && b[6] == 0x1A && b[7] == 0x0A) {
            return ".png";
        }
        if (b.length >= 3 && b[0] == (byte) 0xFF && b[1] == (byte) 0xD8 && b[2] == (byte) 0xFF) {
            return ".jpg";
        }
        throw new InvalidUploadException("Invalid image magic bytes; only PNG and JPEG are supported.");
    }
}
