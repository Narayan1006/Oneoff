package com.oneoff.service;

import com.oneoff.domain.Claim;
import com.oneoff.domain.ClaimState;
import com.oneoff.domain.Component;
import com.oneoff.domain.ComponentStatus;
import com.oneoff.domain.Delivery;
import com.oneoff.domain.Download;
import com.oneoff.domain.User;
import com.oneoff.repository.ClaimRepository;
import com.oneoff.repository.ComponentRepository;
import com.oneoff.repository.DeliveryRepository;
import com.oneoff.repository.DownloadRepository;
import com.oneoff.repository.UserRepository;
import com.oneoff.service.ComponentService.ResourceNotFoundException;
import com.oneoff.storage.StorageService;
import com.oneoff.storage.ZipValidator;
import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

@Service
public class DeliveryService {

    private static final Logger log = LoggerFactory.getLogger(DeliveryService.class);
    private static final int STREAM_BUFFER_SIZE = 8192;
    private static final int MAX_IP_LENGTH = 64;
    private static final int MAX_USER_AGENT_LENGTH = 256;

    public record OwnedComponentSummary(
        UUID id,
        String title,
        String category,
        int version,
        Instant createdAt,
        long downloadCount,
        UUID licenseId
    ) {}

    public record PreparedDownload(
        Delivery delivery,
        Component component,
        Path zipPath,
        long contentLength
    ) {}

    public record DeliveryLookupResult(
        UUID deliveryId,
        UUID componentId,
        String componentTitle,
        UUID ownerId,
        String ownerHandle,
        UUID licenseId,
        String sha256,
        int version,
        Instant createdAt,
        long downloadCount
    ) {}

    private record VerifiedOwnership(Component component, Claim claim, String ownerHandle) {}

    private final ComponentRepository componentRepository;
    private final ClaimRepository claimRepository;
    private final DeliveryRepository deliveryRepository;
    private final DownloadRepository downloadRepository;
    private final UserRepository userRepository;
    private final StorageService storageService;
    private final ZipValidator zipValidator;
    private final TransactionTemplate transactionTemplate;
    private final Clock clock;

    public DeliveryService(
        ComponentRepository componentRepository,
        ClaimRepository claimRepository,
        DeliveryRepository deliveryRepository,
        DownloadRepository downloadRepository,
        UserRepository userRepository,
        StorageService storageService,
        ZipValidator zipValidator,
        TransactionTemplate transactionTemplate,
        Clock clock
    ) {
        this.componentRepository = componentRepository;
        this.claimRepository = claimRepository;
        this.deliveryRepository = deliveryRepository;
        this.downloadRepository = downloadRepository;
        this.userRepository = userRepository;
        this.storageService = storageService;
        this.zipValidator = zipValidator;
        this.transactionTemplate = transactionTemplate;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public List<OwnedComponentSummary> listOwnedComponents(UUID ownerId) {
        return componentRepository.findByOwnerIdOrderByCreatedAtDesc(ownerId).stream()
            .filter(c -> c.getStatus() == ComponentStatus.ACQUIRED)
            .map(c -> {
                Optional<Delivery> delivery = deliveryRepository.findByComponentId(c.getId());
                int version = delivery.map(Delivery::getCurrentVersion).orElse(1);
                long downloads = delivery.map(d -> downloadRepository.countByDeliveryId(d.getId())).orElse(0L);
                UUID licenseId = delivery.map(Delivery::getLicenseId).orElse(null);
                return new OwnedComponentSummary(
                    c.getId(),
                    c.getTitle(),
                    c.getCategory().name().toLowerCase(Locale.ROOT),
                    version,
                    c.getCreatedAt(),
                    downloads,
                    licenseId
                );
            })
            .toList();
    }

    /**
     * Verifies ownership inside a short read transaction, builds the personalized zip OUTSIDE any
     * DB transaction or row lock, and then persists the delivery record under the unique
     * {@code claim_id} constraint (cleaning up the loser's file on concurrent first-download races).
     */
    public PreparedDownload prepareDownload(UUID componentId, UUID callerId) {
        VerifiedOwnership verified = transactionTemplate.execute(status -> {
            status.setRollbackOnly();
            Component component = componentRepository.findById(componentId)
                .orElseThrow(() -> new ResourceNotFoundException("Component not found."));

            if (component.getStatus() != ComponentStatus.ACQUIRED || !callerId.equals(component.getOwnerId())) {
                throw new ResourceNotFoundException("Component not found.");
            }

            Claim confirmedClaim = claimRepository.findByComponentIdAndState(componentId, ClaimState.CONFIRMED)
                .filter(c -> callerId.equals(c.getUserId()))
                .orElseThrow(() -> new ResourceNotFoundException("Component not found."));

            User owner = userRepository.findById(callerId)
                .orElseThrow(() -> new ResourceNotFoundException("Owner not found."));

            return new VerifiedOwnership(component, confirmedClaim, owner.getHandle());
        });

        Delivery delivery = deliveryRepository.findByClaimId(verified.claim().getId())
            .orElseGet(() -> buildAndPersistDelivery(verified.component(), verified.claim(), verified.ownerHandle()));

        Path zipPath = storageService.resolveDeliverySafe(delivery.getFilePath());
        try {
            long size = Files.size(zipPath);
            return new PreparedDownload(delivery, verified.component(), zipPath, size);
        } catch (IOException e) {
            throw new IllegalStateException("Failed to read delivered archive metadata.", e);
        }
    }

    @Transactional
    public void recordDownload(UUID deliveryId, UUID userId, int version, String ipAddress, String userAgent) {
        String safeIp = (ipAddress == null || ipAddress.isBlank()) ? "unknown" : ipAddress;
        if (safeIp.length() > MAX_IP_LENGTH) {
            safeIp = safeIp.substring(0, MAX_IP_LENGTH);
        }
        String safeUa = userAgent;
        if (safeUa != null && safeUa.length() > MAX_USER_AGENT_LENGTH) {
            safeUa = safeUa.substring(0, MAX_USER_AGENT_LENGTH);
        }
        downloadRepository.save(new Download(
            UUID.randomUUID(),
            userId,
            deliveryId,
            version,
            safeIp,
            safeUa,
            Instant.now(clock)
        ));
    }

    @Transactional(readOnly = true)
    public List<DeliveryLookupResult> lookupDeliveries(UUID licenseId, String sha256) {
        if (licenseId == null && (sha256 == null || sha256.isBlank())) {
            throw new IllegalArgumentException("Either licenseId or sha256 query parameter is required.");
        }
        List<Delivery> matches;
        if (licenseId != null) {
            matches = deliveryRepository.findByLicenseId(licenseId).map(List::of).orElse(List.of());
        } else {
            matches = deliveryRepository.findAllBySha256(sha256.trim().toLowerCase(Locale.ROOT));
        }

        return matches.stream()
            .map(d -> {
                String title = componentRepository.findById(d.getComponentId())
                    .map(Component::getTitle)
                    .orElse("unknown");
                String handle = userRepository.findById(d.getOwnerId())
                    .map(User::getHandle)
                    .orElse("unknown");
                long count = downloadRepository.countByDeliveryId(d.getId());
                return new DeliveryLookupResult(
                    d.getId(),
                    d.getComponentId(),
                    title,
                    d.getOwnerId(),
                    handle,
                    d.getLicenseId(),
                    d.getSha256(),
                    d.getCurrentVersion(),
                    d.getCreatedAt(),
                    count
                );
            })
            .toList();
    }

    private Delivery buildAndPersistDelivery(Component component, Claim claim, String ownerHandle) {
        Path sourcePath = storageService.resolveSafe(storageService.getPrivateRoot(), component.getSourceZipPath());
        try (InputStream validationStream = new BufferedInputStream(Files.newInputStream(sourcePath))) {
            zipValidator.validate(validationStream);
        } catch (IOException e) {
            throw new IllegalStateException("Failed to read component source archive.", e);
        }

        UUID deliveryId = UUID.randomUUID();
        UUID licenseId = UUID.randomUUID();
        Instant now = Instant.now(clock);
        LocalDate issuedDate = LocalDate.ofInstant(now, ZoneOffset.UTC);

        String filename = UUID.randomUUID() + ".zip";
        String targetKey = "deliveries/" + filename;
        Path targetPath = storageService.resolveDeliverySafe(targetKey);
        Path tempZip = null;
        try {
            tempZip = Files.createTempFile(storageService.getPrivateDeliveriesRoot(), "delivery-", ".zip.tmp");
            buildPersonalizedZip(sourcePath, tempZip, component, ownerHandle, licenseId, issuedDate, 1);
            String sha256 = computeFileSha256(tempZip);
            Files.move(tempZip, targetPath, StandardCopyOption.REPLACE_EXISTING);

            Delivery candidate = new Delivery(
                deliveryId,
                component.getId(),
                claim.getId(),
                claim.getUserId(),
                licenseId,
                1,
                targetKey,
                sha256,
                now
            );

            try {
                return transactionTemplate.execute(status -> {
                    Optional<Delivery> existing = deliveryRepository.findByClaimId(claim.getId());
                    if (existing.isPresent()) {
                        return existing.get();
                    }
                    return deliveryRepository.saveAndFlush(candidate);
                });
            } catch (DataIntegrityViolationException ex) {
                Files.deleteIfExists(targetPath);
                return deliveryRepository.findByClaimId(claim.getId())
                    .orElseThrow(() -> ex);
            }
        } catch (IOException e) {
            deleteQuietly(targetPath);
            throw new IllegalStateException("Failed to build personalized delivery archive.", e);
        } finally {
            deleteQuietly(tempZip);
            // If a concurrent winner beat us during the pre-insert check above, remove our unused file.
            deliveryRepository.findByClaimId(claim.getId()).ifPresent(winner -> {
                if (!winner.getFilePath().equals(targetKey)) {
                    deleteQuietly(targetPath);
                }
            });
        }
    }

    private void deleteQuietly(Path path) {
        if (path != null) {
            try {
                Files.deleteIfExists(path);
            } catch (IOException ignored) {
                // best effort cleanup
            }
        }
    }

    private void buildPersonalizedZip(
        Path sourceZip,
        Path targetTempZip,
        Component component,
        String ownerHandle,
        UUID licenseId,
        LocalDate issuedDate,
        int version
    ) throws IOException {
        Set<String> seenEntries = new HashSet<>();
        byte[] buffer = new byte[STREAM_BUFFER_SIZE];

        try (
            ZipInputStream zis = new ZipInputStream(new BufferedInputStream(Files.newInputStream(sourceZip)));
            ZipOutputStream zos = new ZipOutputStream(new BufferedOutputStream(Files.newOutputStream(targetTempZip)))
        ) {
            ZipEntry entry;
            while ((entry = zis.getNextEntry()) != null) {
                String entryName = entry.getName();
                if ("license.txt".equalsIgnoreCase(entryName)) {
                    continue;
                }
                if (!seenEntries.add(entryName)) {
                    continue;
                }
                if (entry.isDirectory()) {
                    zos.putNextEntry(new ZipEntry(entryName));
                    zos.closeEntry();
                    continue;
                }

                ByteArrayOutputStream entryOut = new ByteArrayOutputStream();
                int read;
                while ((read = zis.read(buffer)) != -1) {
                    entryOut.write(buffer, 0, read);
                }
                byte[] originalBytes = entryOut.toByteArray();
                byte[] outputBytes = stampEntryIfApplicable(
                    entryName,
                    originalBytes,
                    component.getId(),
                    licenseId,
                    ownerHandle,
                    issuedDate
                );

                zos.putNextEntry(new ZipEntry(entryName));
                zos.write(outputBytes);
                zos.closeEntry();
            }

            String licenseText = buildLicenseText(component, ownerHandle, licenseId, issuedDate, version);
            zos.putNextEntry(new ZipEntry("LICENSE.txt"));
            zos.write(licenseText.getBytes(StandardCharsets.UTF_8));
            zos.closeEntry();
        }
    }

    private byte[] stampEntryIfApplicable(
        String entryName,
        byte[] originalBytes,
        UUID componentId,
        UUID licenseId,
        String ownerHandle,
        LocalDate issuedDate
    ) {
        String lower = entryName.toLowerCase(Locale.ROOT);
        if (lower.endsWith(".json")) {
            return originalBytes;
        }
        boolean isCommentStyle = lower.endsWith(".jsx") || lower.endsWith(".js") || lower.endsWith(".css");
        boolean isHtmlCommentStyle = lower.endsWith(".md");
        boolean isPlainText = lower.endsWith(".txt");
        if (!isCommentStyle && !isHtmlCommentStyle && !isPlainText) {
            return originalBytes;
        }

        try {
            var decoder = StandardCharsets.UTF_8.newDecoder()
                .onMalformedInput(CodingErrorAction.REPORT)
                .onUnmappableCharacter(CodingErrorAction.REPORT);
            String decoded = decoder.decode(ByteBuffer.wrap(originalBytes)).toString();
            String eol = decoded.contains("\r\n") ? "\r\n" : "\n";
            String meta = "OneOff License | componentId: " + componentId
                + " | licenseId: " + licenseId
                + " | owner: @" + ownerHandle
                + " | issued: " + issuedDate;

            String header;
            if (isCommentStyle) {
                header = "/* " + meta + " */" + eol;
            } else if (isHtmlCommentStyle) {
                header = "<!-- " + meta + " -->" + eol;
            } else {
                header = meta + eol + eol;
            }
            return (header + decoded).getBytes(StandardCharsets.UTF_8);
        } catch (CharacterCodingException e) {
            log.warn("Skipping license header stamp for non-UTF-8 entry '{}' in component {}", entryName, componentId);
            return originalBytes;
        }
    }

    private String buildLicenseText(
        Component component,
        String ownerHandle,
        UUID licenseId,
        LocalDate issuedDate,
        int version
    ) {
        return """
            OneOff Personal Component License
            ================================
            Component ID : %s
            Component    : %s
            License ID   : %s
            Owner        : @%s
            Issued Date  : %s
            Version      : %d

            Product Promise:
            This component is delivered to one licensee only (@%s).
            Permitted use: you may use and modify this component in your own
            personal or commercial projects.
            No resale or redistribution as a component library, template pack,
            or standalone asset.

            This file is a product statement for attribution and leak
            traceability, not legal advice and not a claim of copyright
            ownership over AI-generated content.
            """.formatted(
            component.getId(),
            component.getTitle(),
            licenseId,
            ownerHandle,
            issuedDate,
            version,
            ownerHandle
        );
    }

    /**
     * Deletes unreferenced .zip / .zip.tmp files ONLY inside {@code privateRoot/deliveries/}
     * older than {@code gracePeriodSeconds}. Component source zips and original screenshots in
     * {@code privateRoot} are never scanned, and any referenced file is skipped.
     */
    @Transactional(readOnly = true)
    public int cleanupOrphanDeliveryFiles(long gracePeriodSeconds) {
        Instant cutoff = Instant.now(clock).minusSeconds(gracePeriodSeconds);
        int deleted = 0;
        try (var stream = Files.list(storageService.getPrivateDeliveriesRoot())) {
            for (Path file : stream.toList()) {
                if (!Files.isRegularFile(file)) {
                    continue;
                }
                String name = file.getFileName().toString();
                if (!name.endsWith(".zip") && !name.endsWith(".zip.tmp")) {
                    continue;
                }
                Instant modified = Files.getLastModifiedTime(file).toInstant();
                if (!modified.isBefore(cutoff)) {
                    continue;
                }
                String deliveryKey = "deliveries/" + name;
                if (name.endsWith(".zip")
                    && (componentRepository.existsBySourceZipPath(name)
                        || componentRepository.existsBySourceZipPath(deliveryKey)
                        || deliveryRepository.existsByFilePath(deliveryKey)
                        || deliveryRepository.existsByFilePath(name))) {
                    continue;
                }
                if (Files.deleteIfExists(file)) {
                    deleted++;
                }
            }
        } catch (IOException e) {
            log.warn("Failed to scan privateDeliveriesRoot for orphan delivery files", e);
        }
        return deleted;
    }

    private String computeFileSha256(Path file) throws IOException {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] buffer = new byte[STREAM_BUFFER_SIZE];
            try (InputStream in = new BufferedInputStream(Files.newInputStream(file))) {
                int n;
                while ((n = in.read(buffer)) != -1) {
                    digest.update(buffer, 0, n);
                }
            }
            return HexFormat.of().formatHex(digest.digest());
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 unavailable.", e);
        }
    }
}
