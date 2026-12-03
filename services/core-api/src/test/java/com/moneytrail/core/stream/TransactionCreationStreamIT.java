package com.moneytrail.core.stream;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.stream.Collectors;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
class TransactionCreationStreamIT {

    @Autowired
    private TestRestTemplate restTemplate;

    @Autowired
    private EventStreamService streamService;

    @Autowired
    private StringRedisTemplate redis;

    @Autowired
    private StreamProperties properties;

    @BeforeEach
    @AfterEach
    void resetStream() {
        streamService.closeAll();
        redis.delete(properties.bufferKey());
    }

    @Test
    void authenticatedTransactionCreationPublishesSseMarker() {
        String jwt = registerAndLogin();
        RecordingEmitter emitter = new RecordingEmitter();
        streamService.subscribe(emitter, null);

        String idempotencyKey = "stream-marker-" + UUID.randomUUID();
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        headers.setBearerAuth(jwt);
        ResponseEntity<JsonNode> response = restTemplate.postForEntity(
            "/api/v1/transactions",
            new HttpEntity<>(Map.of(
                "senderAccountNumber", "STREAM-S-" + idempotencyKey,
                "receiverAccountNumber", "STREAM-R-" + idempotencyKey,
                "amount", 88000,
                "currency", "USD",
                "idempotencyKey", idempotencyKey,
                "isSynthetic", true
            ), headers),
            JsonNode.class
        );

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        String sseText = emitter.parts().stream()
            .filter(String.class::isInstance)
            .map(String.class::cast)
            .collect(Collectors.joining());
        assertThat(sseText).contains("event:transaction.synthetic");
        assertThat(emitter.parts()).anyMatch(part -> part instanceof StreamEvent event
            && "transaction.synthetic".equals(event.type())
            && idempotencyKey.equals(String.valueOf(event.payload().get("idempotencyKey"))));
    }

    private String registerAndLogin() {
        String username = "stream_it_" + UUID.randomUUID().toString().substring(0, 8);
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        restTemplate.postForEntity(
            "/api/v1/auth/register",
            new HttpEntity<>(Map.of(
                "username", username,
                "email", username + "@example.com",
                "password", "StreamItPass!2026",
                "fullName", "Stream IT"
            ), headers),
            JsonNode.class
        );
        ResponseEntity<JsonNode> login = restTemplate.postForEntity(
            "/api/v1/auth/login",
            new HttpEntity<>(Map.of("usernameOrEmail", username, "password", "StreamItPass!2026"), headers),
            JsonNode.class
        );
        assertThat(login.getStatusCode()).isEqualTo(HttpStatus.OK);
        return login.getBody().path("accessToken").asText();
    }

    /** Captures raw SSE chunks emitted by a streaming subscription. */
    private static final class RecordingEmitter extends SseEmitter {

        private final List<Object> parts = new CopyOnWriteArrayList<>();

        @Override
        public void send(SseEventBuilder builder) {
            builder.build().forEach(part -> parts.add(part.getData()));
        }

        private List<Object> parts() {
            return parts;
        }
    }
}
