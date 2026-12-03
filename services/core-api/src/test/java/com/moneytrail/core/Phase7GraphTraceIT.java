package com.moneytrail.core;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.test.context.ActiveProfiles;

/**
 * HTTP/JSON integration coverage for the Phase 7 graph projection, network explorer API,
 * follow-the-money traversal and minimal case creation, exercised against real JPA persistence.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
class Phase7GraphTraceIT {

    @Autowired
    private TestRestTemplate restTemplate;

    @Test
    void batchSeedIsProjectedIntoGraphAndRebuildIsIdempotent() {
        HttpHeaders auth = login();
        String marker = uniqueMarker("GRAPH");
        String source = "IT-S-" + marker;
        String hop = "IT-A-" + marker;
        String sink = "IT-T-" + marker;

        ResponseEntity<JsonNode> batch = postJson(
            "/api/v1/transactions/batch",
            Map.of("transactions", List.of(
                tx(source, hop, "1000.00", marker + "-1"),
                tx(hop, sink, "900.00", marker + "-2"),
                tx(hop, sink, "800.00", marker + "-3")
            )),
            auth
        );
        assertThat(batch.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        assertThat(batch.getBody()).isNotNull();
        assertThat(batch.getBody().path("requested").asInt()).isEqualTo(3);
        assertThat(batch.getBody().path("created").asInt()).isEqualTo(3);

        ResponseEntity<JsonNode> graph = exchange(
            "/api/v1/network/graph?accountId=" + source + "&limit=100",
            HttpMethod.GET,
            null,
            auth
        );
        assertThat(graph.getStatusCode()).isEqualTo(HttpStatus.OK);
        JsonNode graphBody = graph.getBody();
        assertThat(graphBody).isNotNull();
        assertThat(graphBody.path("backend").asText()).isEqualTo("networkx");
        assertThat(graphBody.path("nodeCount").asInt()).isGreaterThanOrEqualTo(2);
        assertThat(graphBody.path("edgeCount").asInt()).isGreaterThanOrEqualTo(1);
        assertThat(accountNumbers(graphBody.path("nodes"))).contains(source, hop);

        JsonNode firstNode = graphBody.path("nodes").get(0);
        assertThat(firstNode.path("id").asText()).isNotBlank();
        assertThat(firstNode.has("riskScore")).isTrue();
        assertThat(firstNode.has("degree")).isTrue();

        ResponseEntity<JsonNode> rebuild = postJson("/api/v1/network/rebuild", Map.of(), auth);
        assertThat(rebuild.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(rebuild.getBody()).isNotNull();
        assertThat(rebuild.getBody().path("nodeCount").asInt()).isGreaterThanOrEqualTo(2);
        assertThat(rebuild.getBody().path("edgeCount").asInt()).isGreaterThanOrEqualTo(1);

        ResponseEntity<JsonNode> again = exchange(
            "/api/v1/network/graph?accountId=" + source + "&limit=100",
            HttpMethod.GET,
            null,
            auth
        );
        assertThat(again.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(again.getBody().path("edgeCount").asInt())
            .isEqualTo(graphBody.path("edgeCount").asInt());
    }

    @Test
    void traceEngineOrdersFundFlowAndDetectsCyclesIntermediariesAndRepeats() {
        HttpHeaders auth = login();
        String marker = uniqueMarker("TRACE");
        String source = "IT-S-" + marker;
        String a = "IT-A-" + marker;
        String b = "IT-B-" + marker;
        String terminal = "IT-T-" + marker;

        ResponseEntity<JsonNode> batch = postJson(
            "/api/v1/transactions/batch",
            Map.of("transactions", List.of(
                tx(source, a, "1000.00", marker + "-1"),
                tx(a, b, "900.00", marker + "-2"),
                tx(b, source, "800.00", marker + "-3"),
                tx(source, a, "500.00", marker + "-4"),
                tx(b, terminal, "700.00", marker + "-5")
            )),
            auth
        );
        assertThat(batch.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        assertThat(batch.getBody().path("created").asInt()).isEqualTo(5);

        ResponseEntity<JsonNode> trace = postJson(
            "/api/v1/investigations/trace",
            Map.of(
                "sourceAccount", source,
                "maxDepth", 4,
                "minAmount", 1
            ),
            auth
        );
        assertThat(trace.getStatusCode()).isEqualTo(HttpStatus.OK);
        JsonNode body = trace.getBody();
        assertThat(body).isNotNull();

        assertThat(body.path("sourceAccount").asText()).isEqualTo(source);
        assertThat(body.path("hopCount").asInt()).isGreaterThanOrEqualTo(3);
        assertThat(body.path("transactionCount").asInt()).isGreaterThanOrEqualTo(5);

        BigDecimal gross = body.path("grossVolume").decimalValue();
        BigDecimal unique = body.path("uniqueTransactionSum").decimalValue();
        BigDecimal estimated = body.path("estimatedFundFlow").decimalValue();
        assertThat(gross).isGreaterThanOrEqualTo(unique);
        assertThat(unique).isGreaterThanOrEqualTo(estimated);
        assertThat(estimated).isPositive();

        assertThat(body.path("cycles")).isNotEmpty();
        assertThat(body.path("intermediaries")).isNotEmpty();
        assertThat(body.path("repeatedTransfers")).isNotEmpty();
        assertThat(body.path("paths")).isNotEmpty();

        assertThat(accountNumbers(body.path("nodes")))
            .contains(source, a, b, terminal);
        assertThat(body.path("edges").size()).isGreaterThanOrEqualTo(5);
    }

    @Test
    void caseCreationPersistsOpenHighPriorityInvestigation() {
        HttpHeaders auth = login();
        String marker = uniqueMarker("CASE");

        ResponseEntity<JsonNode> response = postJson(
            "/api/v1/cases",
            Map.of(
                "title", "Follow the money " + marker,
                "description", "Trace generated by integration test " + marker,
                "priority", "HIGH"
            ),
            auth
        );

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        JsonNode body = response.getBody();
        assertThat(body).isNotNull();
        assertThat(body.path("caseNumber").asText()).startsWith("CASE-");
        assertThat(body.path("title").asText()).contains(marker);
        assertThat(body.path("status").asText()).isEqualTo("OPEN");
        assertThat(body.path("priority").asText()).isEqualTo("HIGH");
        assertThat(body.path("synthetic").asBoolean()).isFalse();
        assertThat(body.path("id").asText()).isNotBlank();
    }

    private HttpHeaders login() {
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        String username = "phase7_it_" + suffix;
        String email = username + "@example.com";
        String password = "StrongPhase7!2026";

        HttpHeaders json = new HttpHeaders();
        json.setContentType(MediaType.APPLICATION_JSON);

        ResponseEntity<JsonNode> register = restTemplate.postForEntity(
            "/api/v1/auth/register",
            new HttpEntity<>(Map.of(
                "username", username,
                "email", email,
                "password", password,
                "fullName", "Phase 7 IT"
            ), json),
            JsonNode.class
        );
        assertThat(register.getStatusCode()).isEqualTo(HttpStatus.CREATED);

        ResponseEntity<JsonNode> login = restTemplate.postForEntity(
            "/api/v1/auth/login",
            new HttpEntity<>(Map.of("usernameOrEmail", username, "password", password), json),
            JsonNode.class
        );
        assertThat(login.getStatusCode()).isEqualTo(HttpStatus.OK);
        String token = login.getBody().path("accessToken").asText();
        assertThat(token).isNotBlank();

        HttpHeaders auth = new HttpHeaders();
        auth.setBearerAuth(token);
        auth.setContentType(MediaType.APPLICATION_JSON);
        return auth;
    }

    private ResponseEntity<JsonNode> postJson(String path, Object body, HttpHeaders headers) {
        return restTemplate.postForEntity(path, new HttpEntity<>(body, headers), JsonNode.class);
    }

    private ResponseEntity<JsonNode> exchange(
        String path,
        HttpMethod method,
        Object body,
        HttpHeaders headers
    ) {
        return restTemplate.exchange(path, method, new HttpEntity<>(body, headers), JsonNode.class);
    }

    private static Map<String, Object> tx(
        String sender,
        String receiver,
        String amount,
        String idempotencyKey
    ) {
        Map<String, Object> tx = new LinkedHashMap<>();
        tx.put("idempotencyKey", idempotencyKey);
        tx.put("senderAccountNumber", sender);
        tx.put("receiverAccountNumber", receiver);
        tx.put("amount", new BigDecimal(amount));
        tx.put("currency", "USD");
        tx.put("txTimestamp", OffsetDateTime.now().toString());
        tx.put("isSynthetic", true);
        return tx;
    }

    private static List<String> accountNumbers(JsonNode nodes) {
        List<String> numbers = new ArrayList<>();
        for (JsonNode node : nodes) {
            numbers.add(node.path("accountNumber").asText());
        }
        return numbers;
    }

    private static String uniqueMarker(String prefix) {
        return prefix + "-" + UUID.randomUUID().toString().replace("-", "").substring(0, 10);
    }
}
