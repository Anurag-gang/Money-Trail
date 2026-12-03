package com.moneytrail.core.web.controller;

import com.moneytrail.core.service.GraphQuery;
import com.moneytrail.core.service.GraphStore;
import com.moneytrail.core.web.dto.GraphRebuildResponse;
import com.moneytrail.core.web.dto.NetworkGraphResponse;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/network")
public class NetworkController {

    private final GraphStore graphStore;

    public NetworkController(GraphStore graphStore) {
        this.graphStore = graphStore;
    }

    @GetMapping("/graph")
    public ResponseEntity<NetworkGraphResponse> graph(
        @RequestParam(required = false) String accountId,
        @RequestParam(required = false) String search,
        @RequestParam(required = false) String riskTier,
        @RequestParam(required = false) String backend,
        @RequestParam(defaultValue = "100") int limit
    ) {
        GraphQuery query = new GraphQuery(accountId, search, riskTier, backend, limit);
        return ResponseEntity.ok(graphStore.graph(query));
    }

    @PostMapping("/rebuild")
    public ResponseEntity<GraphRebuildResponse> rebuild() {
        return ResponseEntity.ok(graphStore.rebuild());
    }

    @GetMapping
    public ResponseEntity<NetworkGraphResponse> expand(
        @RequestParam(required = false) String accountId,
        @RequestParam(required = false) String search,
        @RequestParam(required = false) String riskTier,
        @RequestParam(required = false) String backend,
        @RequestParam(defaultValue = "100") int limit
    ) {
        GraphQuery query = new GraphQuery(accountId, search, riskTier, backend, limit);
        return ResponseEntity.ok(graphStore.graph(query));
    }

    @PostMapping
    public ResponseEntity<NetworkGraphResponse> expandPost(
        @RequestParam(required = false) String accountId,
        @RequestParam(required = false) String search,
        @RequestParam(required = false) String riskTier,
        @RequestParam(required = false) String backend,
        @RequestParam(defaultValue = "100") int limit
    ) {
        GraphQuery query = new GraphQuery(accountId, search, riskTier, backend, limit);
        return ResponseEntity.ok(graphStore.graph(query));
    }
}
