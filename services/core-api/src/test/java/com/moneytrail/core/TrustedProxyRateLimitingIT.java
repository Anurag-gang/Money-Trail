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

/**
 * Verifies that {@code X-Forwarded-For} is honoured only for configured trusted proxies,
 * and that the right-most untrusted hop becomes the rate-limit identity.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@TestPropertySource(properties = {
    "app.rate-limit.enabled=true",
    "app.rate-limit.auth-per-minute=2",
    "app.rate-limit.trusted-proxies=127.0.0.1,::1"
})
class TrustedProxyRateLimitingIT {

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
    void trustedProxyHeaderSeparatesClientsByForwardedAddress() {
        // Client A exhausts its own bucket (2 requests/min).
        assertThat(loginAs("198.51.100.10").getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
        assertThat(loginAs("198.51.100.10").getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
        assertThat(loginAs("198.51.100.10").getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS);

        // Client B has an independent bucket even though the socket peer is the same proxy.
        assertThat(loginAs("198.51.100.11").getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
    }

    @Test
    void spoofedLeftmostValueDoesNotOverrideAppendedClientAddress() {
        // The proxy appends the real client address to whatever the client sent.
        assertThat(loginAs("6.6.6.6, 198.51.100.20").getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
        assertThat(loginAs("7.7.7.7, 198.51.100.20").getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
        assertThat(loginAs("8.8.8.8, 198.51.100.20").getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS);
    }

    private ResponseEntity<JsonNode> loginAs(String forwardedFor) {
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        headers.set("X-Forwarded-For", forwardedFor);
        HttpEntity<Map<String, String>> entity = new HttpEntity<>(
            Map.of("usernameOrEmail", "trusted_proxy_user", "password", "WrongPass!123"),
            headers
        );
        return restTemplate.postForEntity("/api/v1/auth/login", entity, JsonNode.class);
    }
}
