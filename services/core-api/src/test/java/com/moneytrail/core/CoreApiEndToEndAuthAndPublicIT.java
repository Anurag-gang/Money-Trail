package com.moneytrail.core;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
class CoreApiEndToEndAuthAndPublicIT {

    @Autowired
    private TestRestTemplate restTemplate;

    @Autowired
    private StringRedisTemplate stringRedisTemplate;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Test
    void healthAndPrometheusEndpointsArePublicAndHealthy() {
        ResponseEntity<JsonNode> health = restTemplate.getForEntity("/api/v1/health", JsonNode.class);
        assertThat(health.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(health.getBody()).isNotNull();
        assertThat(health.getBody().path("status").asText()).isEqualTo("UP");
        assertThat(health.getBody().path("dependencies").path("postgres").path("status").asText()).isEqualTo("UP");
        assertThat(health.getBody().path("dependencies").path("redis").path("status").asText()).isEqualTo("UP");

        ResponseEntity<String> prom = restTemplate.getForEntity("/actuator/prometheus", String.class);
        assertThat(prom.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(prom.getBody()).contains("jvm_");
    }

    @Test
    void publicDemoEndpointsReturnLiveSyntheticMetricsAndTrace() {
        ResponseEntity<JsonNode> metricsResp = restTemplate.getForEntity("/api/v1/public/demo-metrics", JsonNode.class);
        assertThat(metricsResp.getStatusCode()).isEqualTo(HttpStatus.OK);
        JsonNode metrics = metricsResp.getBody();
        assertThat(metrics).isNotNull();
        assertThat(metrics.path("isSynthetic").asBoolean()).isTrue();
        assertThat(metrics.path("disclaimer").asText()).contains("do not establish actual criminal conduct");
        assertThat(metrics.path("totalAccounts").asLong()).isGreaterThanOrEqualTo(6L);
        assertThat(metrics.path("totalTransactions").asLong()).isGreaterThanOrEqualTo(10L);
        assertThat(metrics.path("enabledDetectionRules").asLong()).isEqualTo(10L);

        ResponseEntity<JsonNode> traceResp = restTemplate.getForEntity("/api/v1/public/demo-trace", JsonNode.class);
        assertThat(traceResp.getStatusCode()).isEqualTo(HttpStatus.OK);
        JsonNode trace = traceResp.getBody();
        assertThat(trace).isNotNull();
        assertThat(trace.path("isSynthetic").asBoolean()).isTrue();
        assertThat(trace.path("hasCircularPattern").asBoolean()).isTrue();
        assertThat(trace.path("hopCount").asInt()).isGreaterThanOrEqualTo(3);
        assertThat(trace.path("grossVolume").decimalValue())
            .isGreaterThanOrEqualTo(trace.path("uniqueTransactionSum").decimalValue());
        assertThat(trace.path("estimatedFundFlow").decimalValue()).isPositive();
        assertThat(trace.path("nodes")).hasSize(6);
        assertThat(trace.path("edges")).hasSize(10);
    }

    @Test
    void registerForcesAnalystLoginAuditsAndLogoutRevokesJwtInRedis() {
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        String username = "it_user_" + suffix;
        String email = username + "@example.com";

        HttpHeaders jsonHeaders = new HttpHeaders();
        jsonHeaders.setContentType(MediaType.APPLICATION_JSON);

        // 1. Register attempting role=ADMIN -> must enforce ANALYST
        ResponseEntity<JsonNode> regResp = restTemplate.postForEntity(
            "/api/v1/auth/register",
            new HttpEntity<>(Map.of(
                "username", username,
                "email", email,
                "password", "StrongItPass!2026",
                "fullName", "IT Tester",
                "role", "ADMIN"
            ), jsonHeaders),
            JsonNode.class
        );
        assertThat(regResp.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        assertThat(regResp.getBody()).isNotNull();
        assertThat(regResp.getBody().path("user").path("role").asText()).isEqualTo("ANALYST");

        // 2. Bad login -> 401 ProblemDetail + LOGIN_FAILED audit record
        ResponseEntity<JsonNode> badLogin = restTemplate.postForEntity(
            "/api/v1/auth/login",
            new HttpEntity<>(Map.of("usernameOrEmail", username, "password", "WrongPass!999"), jsonHeaders),
            JsonNode.class
        );
        assertThat(badLogin.getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
        assertThat(badLogin.getHeaders().getContentType().toString()).contains("application/problem+json");

        Integer failedAuditCount = jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM audit_logs WHERE action = 'LOGIN_FAILED' AND actor_username = ?",
            Integer.class,
            username
        );
        assertThat(failedAuditCount).isGreaterThanOrEqualTo(1);

        // 3. Valid login -> 200 JWT
        ResponseEntity<JsonNode> loginResp = restTemplate.postForEntity(
            "/api/v1/auth/login",
            new HttpEntity<>(Map.of("usernameOrEmail", username, "password", "StrongItPass!2026"), jsonHeaders),
            JsonNode.class
        );
        assertThat(loginResp.getStatusCode()).isEqualTo(HttpStatus.OK);
        String jwt = loginResp.getBody().path("accessToken").asText();
        assertThat(jwt).isNotBlank();

        // 4. GET /me with Bearer token -> 200
        HttpHeaders authHeaders = new HttpHeaders();
        authHeaders.setBearerAuth(jwt);
        ResponseEntity<JsonNode> meResp = restTemplate.exchange(
            "/api/v1/auth/me",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders),
            JsonNode.class
        );
        assertThat(meResp.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(meResp.getBody().path("username").asText()).isEqualTo(username);
        assertThat(meResp.getBody().path("role").asText()).isEqualTo("ANALYST");

        // 5. POST /logout -> 204 and JTI blacklisted in Redis
        ResponseEntity<Void> logoutResp = restTemplate.exchange(
            "/api/v1/auth/logout",
            HttpMethod.POST,
            new HttpEntity<>(authHeaders),
            Void.class
        );
        assertThat(logoutResp.getStatusCode()).isEqualTo(HttpStatus.NO_CONTENT);
        assertThat(stringRedisTemplate.keys("revoked:jti:*")).isNotEmpty();

        // 6. Replay same JWT on /me -> 401 ProblemDetail
        ResponseEntity<JsonNode> replayResp = restTemplate.exchange(
            "/api/v1/auth/me",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders),
            JsonNode.class
        );
        assertThat(replayResp.getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
        assertThat(replayResp.getHeaders().getContentType().toString()).contains("application/problem+json");
    }
}
