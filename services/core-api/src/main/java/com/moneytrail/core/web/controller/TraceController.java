package com.moneytrail.core.web.controller;

import com.moneytrail.core.service.TraceService;
import com.moneytrail.core.web.dto.TraceRequest;
import com.moneytrail.core.web.dto.TraceResponse;
import jakarta.validation.Valid;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/investigations")
public class TraceController {

    private final TraceService traceService;

    public TraceController(TraceService traceService) {
        this.traceService = traceService;
    }

    @PostMapping("/trace")
    public ResponseEntity<TraceResponse> trace(@Valid @RequestBody TraceRequest request) {
        return ResponseEntity.ok(traceService.trace(request));
    }
}
