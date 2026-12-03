package com.moneytrail.core.web.controller;

import com.moneytrail.core.service.PublicDemoService;
import com.moneytrail.core.web.dto.DemoMetricsResponse;
import com.moneytrail.core.web.dto.DemoTraceResponse;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/public")
public class PublicDemoController {

    private final PublicDemoService publicDemoService;

    public PublicDemoController(PublicDemoService publicDemoService) {
        this.publicDemoService = publicDemoService;
    }

    @GetMapping("/demo-metrics")
    public ResponseEntity<DemoMetricsResponse> demoMetrics() {
        return ResponseEntity.ok(publicDemoService.getDemoMetrics());
    }

    @GetMapping("/demo-trace")
    public ResponseEntity<DemoTraceResponse> demoTrace() {
        return ResponseEntity.ok(publicDemoService.getDemoTrace());
    }
}
