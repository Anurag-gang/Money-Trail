package com.moneytrail.core.web.controller;

import com.moneytrail.core.security.UserPrincipal;
import com.moneytrail.core.service.DetectionService;
import com.moneytrail.core.web.dto.DetectionMetricsResponse;
import com.moneytrail.core.web.dto.DetectionResultResponse;
import com.moneytrail.core.web.dto.DetectionRuleResponse;
import com.moneytrail.core.web.dto.DetectionRuleUpdateRequest;
import com.moneytrail.core.web.dto.DetectionTrainResponse;
import com.moneytrail.core.web.dto.PageResponse;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import java.util.List;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/detection")
public class DetectionController {

    private final DetectionService detectionService;

    public DetectionController(DetectionService detectionService) {
        this.detectionService = detectionService;
    }

    @GetMapping("/results")
    public ResponseEntity<PageResponse<DetectionResultResponse>> listResults(
        @RequestParam(required = false) String severity,
        @RequestParam(defaultValue = "0") int page,
        @RequestParam(defaultValue = "50") int size
    ) {
        return ResponseEntity.ok(detectionService.listResults(severity, page, size));
    }

    @GetMapping("/rules")
    public ResponseEntity<List<DetectionRuleResponse>> listRules() {
        return ResponseEntity.ok(detectionService.listRules());
    }

    @PutMapping("/rules/{id}")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<DetectionRuleResponse> putRule(
        @PathVariable UUID id,
        @Valid @RequestBody DetectionRuleUpdateRequest request,
        @AuthenticationPrincipal UserPrincipal principal,
        HttpServletRequest httpRequest
    ) {
        return ResponseEntity.ok(detectionService.updateRule(
            id, request, principal, httpRequest.getRemoteAddr(), httpRequest.getHeader("User-Agent")
        ));
    }

    @PatchMapping("/rules/{id}")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<DetectionRuleResponse> patchRule(
        @PathVariable UUID id,
        @Valid @RequestBody DetectionRuleUpdateRequest request,
        @AuthenticationPrincipal UserPrincipal principal,
        HttpServletRequest httpRequest
    ) {
        return ResponseEntity.ok(detectionService.updateRule(
            id, request, principal, httpRequest.getRemoteAddr(), httpRequest.getHeader("User-Agent")
        ));
    }

    @GetMapping("/metrics")
    public ResponseEntity<DetectionMetricsResponse> metrics() {
        return ResponseEntity.ok(detectionService.getMetrics());
    }

    @PostMapping("/train")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<DetectionTrainResponse> train(
        @AuthenticationPrincipal UserPrincipal principal,
        HttpServletRequest httpRequest
    ) {
        return ResponseEntity.ok(detectionService.trainModel(
            principal, httpRequest.getRemoteAddr(), httpRequest.getHeader("User-Agent")
        ));
    }
}
