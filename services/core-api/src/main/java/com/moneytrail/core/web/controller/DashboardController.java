package com.moneytrail.core.web.controller;

import com.moneytrail.core.service.DashboardService;
import com.moneytrail.core.web.dto.DashboardMetricsResponse;
import com.moneytrail.core.web.exception.ApiBadRequestException;
import java.time.Instant;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/dashboard")
public class DashboardController {

    private final DashboardService dashboardService;

    public DashboardController(DashboardService dashboardService) {
        this.dashboardService = dashboardService;
    }

    @GetMapping("/summary")
    public ResponseEntity<DashboardMetricsResponse> summary(
        @RequestParam(required = false) String window,
        @RequestParam(required = false) String from,
        @RequestParam(required = false) String to
    ) {
        return ResponseEntity.ok(dashboardService.summary(window, parseInstant(from), parseInstant(to)));
    }

    private static Instant parseInstant(String value) {
        if (value == null || value.isBlank()) {
            return null;
        }
        try {
            return Instant.parse(value.trim());
        } catch (RuntimeException ex) {
            throw new ApiBadRequestException("Invalid ISO-8601 timestamp: " + value);
        }
    }
}
