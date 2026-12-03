package com.moneytrail.core;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import io.lettuce.core.RedisClient;
import io.lettuce.core.api.StatefulRedisConnection;
import io.lettuce.core.api.sync.RedisCommands;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@TestPropertySource(properties = {
    "app.rate-limit.enabled=true",
    "app.rate-limit.auth-per-minute=3"
})
class RateLimitingIT {

    @Autowired
    private TestRestTemplate restTemplate;

    @Autowired
    private RedisClient redisClient;

    @BeforeEach
    void clearRateLimitBucketsBeforeEach() {
        clearRateLimitBuckets();
    }

    @AfterEach
    void clearRateLimitBucketsAfterEach() {
        clearRateLimitBuckets();
    }

    private void clearRateLimitBuckets() {
        try (StatefulRedisConnection<String, String> connection = redisClient.connect()) {
            RedisCommands<String, String> commands = connection.sync();
            List<String> keys = commands.keys("rl:*");
            if (!keys.isEmpty()) {
                commands.del(keys.toArray(String[]::new));
            }
        }
    }

    @Test
    void authEndpointBurstTriggers429ProblemDetailWithRetryAfter() {
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        headers.set("X-Forwarded-For", "198.51.100.77");

        HttpEntity<Map<String, String>> entity = new HttpEntity<>(
            Map.of("usernameOrEmail", "nonexistent_rl_user", "password", "WrongPass!123"),
            headers
        );

        for (int i = 0; i < 3; i++) {
            ResponseEntity<JsonNode> resp = restTemplate.postForEntity("/api/v1/auth/login", entity, JsonNode.class);
            assertThat(resp.getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
            assertThat(resp.getHeaders().getFirst("X-RateLimit-Remaining")).isNotNull();
        }

        ResponseEntity<JsonNode> limited = restTemplate.postForEntity("/api/v1/auth/login", entity, JsonNode.class);
        assertThat(limited.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS);
        assertThat(limited.getHeaders().getContentType().toString()).contains("application/problem+json");
        assertThat(limited.getHeaders().getFirst("Retry-After")).isNotBlank();
        assertThat(limited.getHeaders().getFirst("X-RateLimit-Remaining")).isEqualTo("0");
        assertThat(limited.getBody()).isNotNull();
        assertThat(limited.getBody().path("status").asInt()).isEqualTo(429);
    }

    @Test
    void spoofedForwardedForCannotBypassRateLimitWhenNoProxyIsTrusted() {
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);

        for (int i = 0; i < 3; i++) {
            // A different claimed client IP on every attempt must not create new buckets.
            headers.set("X-Forwarded-For", "198.51.100." + (i + 1));
            HttpEntity<Map<String, String>> entity = new HttpEntity<>(
                Map.of("usernameOrEmail", "spoofed_xff_user", "password", "WrongPass!123"),
                headers
            );
            ResponseEntity<JsonNode> resp = restTemplate.postForEntity("/api/v1/auth/login", entity, JsonNode.class);
            assertThat(resp.getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
        }

        headers.set("X-Forwarded-For", "203.0.113.200");
        HttpEntity<Map<String, String>> entity = new HttpEntity<>(
            Map.of("usernameOrEmail", "spoofed_xff_user", "password", "WrongPass!123"),
            headers
        );
        ResponseEntity<JsonNode> limited = restTemplate.postForEntity("/api/v1/auth/login", entity, JsonNode.class);
        assertThat(limited.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS);
        assertThat(limited.getBody()).isNotNull();
        assertThat(limited.getBody().path("type").asText())
            .isEqualTo("https://moneytrail.local/errors/rate-limit-exceeded");
    }
}
