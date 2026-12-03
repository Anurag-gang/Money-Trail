package com.moneytrail.core.web.controller;

import com.moneytrail.core.security.UserPrincipal;
import com.moneytrail.core.service.ReportService;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/reports")
public class ReportController {

    private final ReportService reportService;

    public ReportController(ReportService reportService) {
        this.reportService = reportService;
    }

    @GetMapping("/export")
    public ResponseEntity<byte[]> export(
        @RequestParam String category,
        @RequestParam(defaultValue = "csv") String format,
        @RequestParam(required = false) String from,
        @RequestParam(required = false) String to,
        @AuthenticationPrincipal UserPrincipal principal,
        HttpServletRequest httpRequest
    ) {
        ReportService.ExportedReport exported = reportService.export(
            category,
            format,
            from,
            to,
            principal,
            httpRequest.getRemoteAddr(),
            httpRequest.getHeader("User-Agent")
        );
        return ResponseEntity.ok()
            .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"" + exported.filename() + "\"")
            .contentType(MediaType.parseMediaType(exported.contentType()))
            .body(exported.content());
    }
}
