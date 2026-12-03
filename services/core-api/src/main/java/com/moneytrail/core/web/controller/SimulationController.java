package com.moneytrail.core.web.controller;

import com.moneytrail.core.service.SimulationService;
import com.moneytrail.core.web.dto.SimulationRequest;
import com.moneytrail.core.web.dto.SimulationResponse;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/simulations")
public class SimulationController {

    private final SimulationService simulationService;

    public SimulationController(SimulationService simulationService) {
        this.simulationService = simulationService;
    }

    @PostMapping("/start")
    public ResponseEntity<SimulationResponse> start(
        @RequestBody(required = false) SimulationRequest request
    ) {
        return ResponseEntity.status(HttpStatus.CREATED).body(simulationService.start(request));
    }

    @GetMapping("/{id}")
    public ResponseEntity<SimulationResponse> get(@PathVariable UUID id) {
        return ResponseEntity.ok(simulationService.get(id));
    }

    @PostMapping("/{id}/pause")
    public ResponseEntity<SimulationResponse> pause(@PathVariable UUID id) {
        return ResponseEntity.ok(simulationService.pause(id));
    }

    @PostMapping("/{id}/resume")
    public ResponseEntity<SimulationResponse> resume(@PathVariable UUID id) {
        return ResponseEntity.ok(simulationService.resume(id));
    }

    @PostMapping("/{id}/stop")
    public ResponseEntity<SimulationResponse> stop(@PathVariable UUID id) {
        return ResponseEntity.ok(simulationService.stop(id));
    }
}
