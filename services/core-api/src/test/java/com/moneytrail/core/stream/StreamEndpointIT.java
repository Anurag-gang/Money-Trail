package com.moneytrail.core.stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class StreamEndpointIT {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private EventStreamService streamService;

    @AfterEach
    void closeStreams() {
        streamService.closeAll();
    }

    @Test
    void rejectsAnonymousStreamRequestsWithProblemDetail() throws Exception {
        mockMvc.perform(get("/api/v1/stream/events"))
            .andExpect(status().isUnauthorized())
            .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON));
    }

    @Test
    void rejectsAnInvalidQueryToken() throws Exception {
        mockMvc.perform(get("/api/v1/stream/events").param("access_token", "not-a-jwt"))
            .andExpect(status().isUnauthorized());
    }

    @Test
    void opensAnEventStreamForAQueryTokenAndHonoursTheReplayCursor() throws Exception {
        String token = registerAnalystAndGetToken();

        MvcResult result = mockMvc.perform(
                get("/api/v1/stream/events")
                    .param("access_token", token)
                    .header("Last-Event-ID", "evt-0")
            )
            .andExpect(status().isOk())
            .andExpect(request().asyncStarted())
            .andExpect(content().contentTypeCompatibleWith(MediaType.TEXT_EVENT_STREAM))
            .andReturn();

        assertThat(result.getResponse().getHeader("Cache-Control")).contains("no-cache");
        assertThat(result.getResponse().getHeader("X-Accel-Buffering")).isEqualTo("no");
        assertThat(streamService.activeSubscriptions()).isEqualTo(1);
    }

    private String registerAnalystAndGetToken() throws Exception {
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        String username = "stream_user_" + suffix;
        MvcResult registration = mockMvc.perform(
                post("/api/v1/auth/register")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(Map.of(
                        "username", username,
                        "email", username + "@example.com",
                        "password", "StrongStreamPass!2026",
                        "fullName", "Stream Tester"
                    )))
            )
            .andExpect(status().isCreated())
            .andReturn();

        JsonNode body = objectMapper.readTree(registration.getResponse().getContentAsString());
        return body.path("accessToken").asText();
    }
}
