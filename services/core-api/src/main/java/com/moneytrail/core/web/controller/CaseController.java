package com.moneytrail.core.web.controller;

import com.moneytrail.core.security.UserPrincipal;
import com.moneytrail.core.service.CaseService;
import com.moneytrail.core.web.dto.CaseDetailResponse;
import com.moneytrail.core.web.dto.CaseEvidenceRequest;
import com.moneytrail.core.web.dto.CaseNoteRequest;
import com.moneytrail.core.web.dto.CaseRequest;
import com.moneytrail.core.web.dto.CaseResponse;
import com.moneytrail.core.web.dto.CaseStatusUpdateRequest;
import com.moneytrail.core.web.dto.PageResponse;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/cases")
public class CaseController {

    private final CaseService caseService;

    public CaseController(CaseService caseService) {
        this.caseService = caseService;
    }

    @GetMapping
    public ResponseEntity<PageResponse<CaseResponse>> list(
        @RequestParam(required = false) String status,
        @RequestParam(defaultValue = "0") int page,
        @RequestParam(defaultValue = "50") int size
    ) {
        return ResponseEntity.ok(caseService.list(status, page, size));
    }

    @GetMapping("/{id}")
    public ResponseEntity<CaseDetailResponse> get(@PathVariable UUID id) {
        return ResponseEntity.ok(caseService.getDetail(id));
    }

    @PostMapping
    @PreAuthorize("hasAnyRole('ADMIN', 'INVESTIGATOR')")
    public ResponseEntity<CaseResponse> create(
        @Valid @RequestBody CaseRequest request,
        @AuthenticationPrincipal UserPrincipal principal,
        HttpServletRequest httpRequest
    ) {
        return ResponseEntity.status(HttpStatus.CREATED).body(caseService.create(
            request, principal, httpRequest.getRemoteAddr(), httpRequest.getHeader("User-Agent")
        ));
    }

    @PatchMapping("/{id}/status")
    @PreAuthorize("hasAnyRole('ADMIN', 'INVESTIGATOR')")
    public ResponseEntity<CaseResponse> updateStatus(
        @PathVariable UUID id,
        @Valid @RequestBody CaseStatusUpdateRequest request,
        @AuthenticationPrincipal UserPrincipal principal,
        HttpServletRequest httpRequest
    ) {
        return ResponseEntity.ok(caseService.updateStatus(
            id, request, principal, httpRequest.getRemoteAddr(), httpRequest.getHeader("User-Agent")
        ));
    }

    @PostMapping("/{id}/notes")
    @PreAuthorize("hasAnyRole('ADMIN', 'INVESTIGATOR')")
    public ResponseEntity<CaseDetailResponse.NoteItem> addNote(
        @PathVariable UUID id,
        @RequestBody CaseNoteRequest request,
        @AuthenticationPrincipal UserPrincipal principal,
        HttpServletRequest httpRequest
    ) {
        return ResponseEntity.status(HttpStatus.CREATED).body(caseService.addNote(
            id, request, principal, httpRequest.getRemoteAddr(), httpRequest.getHeader("User-Agent")
        ));
    }

    @PostMapping("/{id}/evidence")
    @PreAuthorize("hasAnyRole('ADMIN', 'INVESTIGATOR')")
    public ResponseEntity<CaseDetailResponse> attachEvidence(
        @PathVariable UUID id,
        @RequestBody CaseEvidenceRequest request,
        @AuthenticationPrincipal UserPrincipal principal,
        HttpServletRequest httpRequest
    ) {
        return ResponseEntity.ok(caseService.attachEvidence(
            id, request, principal, httpRequest.getRemoteAddr(), httpRequest.getHeader("User-Agent")
        ));
    }
}
