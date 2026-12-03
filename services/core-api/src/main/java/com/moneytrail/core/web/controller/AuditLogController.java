package com.moneytrail.core.web.controller;

import com.moneytrail.core.domain.AuditLog;
import com.moneytrail.core.repository.AuditLogRepository;
import com.moneytrail.core.web.dto.AuditLogResponse;
import com.moneytrail.core.web.dto.PageResponse;
import java.util.List;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/audit-logs")
public class AuditLogController {

    private final AuditLogRepository auditLogRepository;

    public AuditLogController(AuditLogRepository auditLogRepository) {
        this.auditLogRepository = auditLogRepository;
    }

    @GetMapping
    @PreAuthorize("hasAnyRole('ADMIN', 'INVESTIGATOR')")
    public ResponseEntity<PageResponse<AuditLogResponse>> list(
        @RequestParam(required = false) String action,
        @RequestParam(defaultValue = "0") int page,
        @RequestParam(defaultValue = "50") int size
    ) {
        int safePage = Math.max(0, page);
        int safeSize = Math.min(Math.max(1, size), 200);
        Pageable pageable = PageRequest.of(safePage, safeSize, Sort.by(Sort.Direction.DESC, "createdAt"));

        Page<AuditLog> result;
        if (action != null && !action.isBlank()) {
            List<AuditLog> filtered = auditLogRepository.findByActionOrderByCreatedAtDesc(action.trim());
            int start = Math.min(safePage * safeSize, filtered.size());
            int end = Math.min(start + safeSize, filtered.size());
            result = new PageImpl<>(filtered.subList(start, end), pageable, filtered.size());
        } else {
            result = auditLogRepository.findAll(pageable);
        }

        return ResponseEntity.ok(PageResponse.from(result.map(AuditLogResponse::from)));
    }
}
