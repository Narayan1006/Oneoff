package com.oneoff.api;

import com.oneoff.service.DeliveryService;
import com.oneoff.service.DeliveryService.DeliveryLookupResult;
import java.util.List;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/admin/deliveries")
@PreAuthorize("hasRole('ADMIN')")
public class AdminDeliveryController {

    private final DeliveryService deliveryService;

    public AdminDeliveryController(DeliveryService deliveryService) {
        this.deliveryService = deliveryService;
    }

    @GetMapping("/lookup")
    public ResponseEntity<List<DeliveryLookupResult>> lookup(
        @RequestParam(name = "licenseId", required = false) UUID licenseId,
        @RequestParam(name = "sha256", required = false) String sha256
    ) {
        return ResponseEntity.ok(deliveryService.lookupDeliveries(licenseId, sha256));
    }
}
