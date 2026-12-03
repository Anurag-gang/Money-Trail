package com.moneytrail.core.web.controller;

import static org.hamcrest.Matchers.containsString;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mockingDetails;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.moneytrail.core.config.CorsConfig;
import com.moneytrail.core.config.CorsProperties;
import com.moneytrail.core.config.SecurityConfig;
import com.moneytrail.core.domain.RoleName;
import com.moneytrail.core.repository.TransactionFilter;
import com.moneytrail.core.security.CustomUserDetailsService;
import com.moneytrail.core.security.JwtAuthenticationFilter;
import com.moneytrail.core.security.JwtService;
import com.moneytrail.core.security.RestAccessDeniedHandler;
import com.moneytrail.core.security.RestAuthenticationEntryPoint;
import com.moneytrail.core.security.TokenBlacklistService;
import com.moneytrail.core.security.UserPrincipal;
import com.moneytrail.core.service.AuditLogService;
import com.moneytrail.core.service.TransactionService;
import com.moneytrail.core.web.dto.PageResponse;
import com.moneytrail.core.web.dto.TransactionImportResult;
import com.moneytrail.core.web.dto.TransactionResponse;
import com.moneytrail.core.web.exception.ApiNotFoundException;
import com.moneytrail.core.web.exception.GlobalExceptionHandler;
import com.moneytrail.core.web.exception.ProblemDetailsFactory;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.mockito.invocation.Invocation;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

@WebMvcTest(controllers = TransactionController.class)
@Import({
    SecurityConfig.class,
    CorsConfig.class,
    GlobalExceptionHandler.class,
    ProblemDetailsFactory.class,
    RestAuthenticationEntryPoint.class,
    RestAccessDeniedHandler.class,
    JwtAuthenticationFilter.class
})
class TransactionControllerWebMvcTest {

    @Autowired
    private MockMvc mockMvc;

    @MockitoBean
    private TransactionService transactionService;

    @MockitoBean
    private JwtService jwtService;

    @MockitoBean
    private TokenBlacklistService tokenBlacklistService;

    @MockitoBean
    private CustomUserDetailsService userDetailsService;

    @MockitoBean
    private AuditLogService auditLogService;

    @TestConfiguration
    @EnableConfigurationProperties(CorsProperties.class)
    static class TestPropsConfig {
        @org.springframework.context.annotation.Bean
        CorsProperties corsProperties() {
            return new CorsProperties(List.of("http://localhost:3001"));
        }
    }

    @Test
    void unauthenticatedListReturns401() throws Exception {
        mockMvc.perform(get("/api/v1/transactions"))
            .andExpect(status().isUnauthorized())
            .andExpect(jsonPath("$.status").value(401));
    }

    @Test
    void listForwardsFiltersAndReturnsPageEnvelope() throws Exception {
        UUID id = UUID.randomUUID();
        PageResponse<TransactionResponse> page = new PageResponse<>(
            List.of(response(id)),
            0,
            25,
            1,
            1,
            true,
            true
        );
        when(transactionService.list(
            eq(new TransactionFilter("acme", "FLAGGED", "WIRE", "API", true, false, null)),
            eq(1),
            eq(50),
            eq("amount"),
            eq("asc")
        )).thenReturn(page);

        mockMvc.perform(get("/api/v1/transactions")
                .param("search", "acme")
                .param("status", "FLAGGED")
                .param("txType", "WIRE")
                .param("channel", "API")
                .param("flagged", "true")
                .param("synthetic", "false")
                .param("page", "1")
                .param("size", "50")
                .param("sort", "amount")
                .param("direction", "asc")
                .with(authentication()))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.content[0].id").value(id.toString()))
            .andExpect(jsonPath("$.content[0].senderAccountNumber").value("SENDER-1"))
            .andExpect(jsonPath("$.page").value(0))
            .andExpect(jsonPath("$.totalElements").value(1));
    }

    @Test
    void listDefaultsToFiftyItemsPerPage() throws Exception {
        when(transactionService.list(
            any(TransactionFilter.class),
            eq(0),
            eq(50),
            eq("txTimestamp"),
            eq("desc")
        )).thenReturn(new PageResponse<>(List.of(), 0, 50, 0, 0, true, true));

        mockMvc.perform(get("/api/v1/transactions").with(authentication()))
            .andExpect(status().isOk());

        org.mockito.Mockito.verify(transactionService).list(
            any(TransactionFilter.class), eq(0), eq(50), eq("txTimestamp"), eq("desc")
        );
    }

    @Test
    void listForwardsScenarioIdFilter() throws Exception {
        UUID scenarioId = UUID.randomUUID();
        when(transactionService.list(
            any(TransactionFilter.class),
            eq(0),
            eq(50),
            eq("txTimestamp"),
            eq("desc")
        )).thenReturn(new PageResponse<>(List.of(), 0, 50, 0, 0, true, true));

        mockMvc.perform(get("/api/v1/transactions")
                .param("scenarioId", scenarioId.toString())
                .with(authentication()))
            .andExpect(status().isOk());

        ArgumentCaptor<TransactionFilter> captor = ArgumentCaptor.forClass(TransactionFilter.class);
        org.mockito.Mockito.verify(transactionService).list(
            captor.capture(), eq(0), eq(50), eq("txTimestamp"), eq("desc")
        );
        assertEquals(scenarioId.toString(), recordComponent(captor.getValue(), "scenarioId"));
    }

    @Test
    void authenticatedTransactionCreateAcceptsSyntheticMarkerPayload() throws Exception {
        String marker = "dash-live-" + UUID.randomUUID();
        String body = """
            {
              "senderAccountNumber": "DASH-S-%s",
              "receiverAccountNumber": "DASH-R-%s",
              "amount": 88000,
              "currency": "USD",
              "txTimestamp": "2026-01-01T00:00:00Z",
              "isSynthetic": true,
              "idempotencyKey": "idem-%s"
            }
            """.formatted(marker, marker, marker);

        mockMvc.perform(post("/api/v1/transactions")
                .contentType(MediaType.APPLICATION_JSON)
                .content(body)
                .with(authentication()))
            .andExpect(status().is2xxSuccessful());

        assertTrue(
            mockingDetails(transactionService).getInvocations().stream()
                .map(Invocation::getMethod)
                .anyMatch(method -> method.getName().equals("create")),
            "Expected TransactionService.create to be invoked for the live marker transaction"
        );
    }

    @Test
    void unknownTransactionReturns404ProblemDetail() throws Exception {
        UUID id = UUID.randomUUID();
        when(transactionService.get(id)).thenThrow(new ApiNotFoundException("Transaction not found."));

        mockMvc.perform(get("/api/v1/transactions/{id}", id).with(authentication()))
            .andExpect(status().isNotFound())
            .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON))
            .andExpect(jsonPath("$.status").value(404))
            .andExpect(jsonPath("$.detail").value("Transaction not found."));
    }

    @Test
    void exportReturnsCsvAttachment() throws Exception {
        when(transactionService.exportCsv(any(TransactionFilter.class), eq("txTimestamp"), eq("desc")))
            .thenReturn("id,description\n1,'=cmd\n");

        mockMvc.perform(get("/api/v1/transactions/export").with(authentication()))
            .andExpect(status().isOk())
            .andExpect(content().contentTypeCompatibleWith("text/csv"))
            .andExpect(header().string("Content-Disposition", containsString("attachment")))
            .andExpect(content().string(containsString("'=cmd")));
    }

    @Test
    void csvImportRejectsEmptyFile() throws Exception {
        MockMultipartFile empty = new MockMultipartFile("file", "empty.csv", "text/csv", new byte[0]);

        mockMvc.perform(multipart("/api/v1/transactions/import")
                .file(empty)
                .with(authentication()))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.detail").value("Uploaded file is empty."));
    }

    @Test
    void csvImportReturnsCounts() throws Exception {
        MockMultipartFile file = new MockMultipartFile(
            "file",
            "transactions.csv",
            "text/csv",
            "senderAccountNumber,receiverAccountNumber,amount\nA,B,1.00\n".getBytes()
        );
        when(transactionService.importCsv(any())).thenReturn(
            new TransactionImportResult(1, 0, 0, List.of())
        );

        mockMvc.perform(multipart("/api/v1/transactions/import")
                .file(file)
                .with(authentication()))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.imported").value(1))
            .andExpect(jsonPath("$.failed").value(0));
    }

    @Test
    void datasetImportRejectsUnknownFormat() throws Exception {
        MockMultipartFile file = new MockMultipartFile(
            "file", "data.csv", "text/csv", "a,b\n1,2\n".getBytes()
        );

        mockMvc.perform(multipart("/api/v1/transactions/import/dataset")
                .file(file)
                .param("format", "NOPE")
                .with(authentication()))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.detail").value("Unsupported dataset format: NOPE"));
    }

    private static org.springframework.test.web.servlet.request.RequestPostProcessor authentication() {
        UserPrincipal analyst = new UserPrincipal(
            UUID.randomUUID(), "analyst1", "a@example.com", "hash", RoleName.ANALYST, true
        );
        return SecurityMockMvcRequestPostProcessors.authentication(
            new UsernamePasswordAuthenticationToken(analyst, null, analyst.getAuthorities())
        );
    }

    private static String recordComponent(Object record, String name) {
        try {
            var component = record.getClass().getRecordComponents();
            for (var field : component) {
                if (field.getName().equals(name)) {
                    Object value = field.getAccessor().invoke(record);
                    return value == null ? null : value.toString();
                }
            }
        } catch (ReflectiveOperationException ex) {
            throw new AssertionError("Unable to read record component " + name, ex);
        }
        throw new AssertionError("Missing record component " + name + " on " + record.getClass());
    }

    private static TransactionResponse response(UUID id) {
        return new TransactionResponse(
            id,
            "idem-1",
            UUID.randomUUID(),
            "SENDER-1",
            UUID.randomUUID(),
            "RECEIVER-1",
            new BigDecimal("100.00"),
            "USD",
            "WIRE",
            "API",
            "FLAGGED",
            OffsetDateTime.parse("2024-01-01T00:00:00Z"),
            new BigDecimal("90.00"),
            true,
            false,
            "PAYSIM",
            null,
            "synthetic",
            OffsetDateTime.parse("2024-01-01T00:00:00Z")
        );
    }
}
