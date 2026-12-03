package com.moneytrail.core.web.controller;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.moneytrail.core.config.CorsConfig;
import com.moneytrail.core.config.CorsProperties;
import com.moneytrail.core.config.SecurityConfig;
import com.moneytrail.core.security.CustomUserDetailsService;
import com.moneytrail.core.security.JwtAuthenticationFilter;
import com.moneytrail.core.security.JwtService;
import com.moneytrail.core.security.RestAccessDeniedHandler;
import com.moneytrail.core.security.RestAuthenticationEntryPoint;
import com.moneytrail.core.security.TokenBlacklistService;
import com.moneytrail.core.repository.AccountRepository;
import com.moneytrail.core.repository.CustomerRepository;
import com.moneytrail.core.repository.InvestigationRepository;
import com.moneytrail.core.repository.SimulationScenarioRepository;
import com.moneytrail.core.repository.TransactionRepository;
import com.moneytrail.core.security.UserPrincipal;
import com.moneytrail.core.service.AuditLogService;
import com.moneytrail.core.service.AuthService;
import com.moneytrail.core.service.CaseService;
import com.moneytrail.core.service.DashboardService;
import com.moneytrail.core.service.GraphQuery;
import com.moneytrail.core.service.GraphStore;
import com.moneytrail.core.service.HealthService;
import com.moneytrail.core.service.PublicDemoService;
import com.moneytrail.core.service.SimulationService;
import com.moneytrail.core.service.TraceService;
import com.moneytrail.core.service.TransactionService;
import com.moneytrail.core.stream.EventStreamService;
import com.moneytrail.core.web.dto.BatchTransactionRequest;
import com.moneytrail.core.web.dto.BatchTransactionResponse;
import com.moneytrail.core.web.dto.CaseRequest;
import com.moneytrail.core.web.dto.CaseResponse;
import com.moneytrail.core.web.dto.GraphRebuildResponse;
import com.moneytrail.core.web.dto.NetworkGraphResponse;
import com.moneytrail.core.web.dto.TraceRequest;
import com.moneytrail.core.web.dto.TraceResponse;
import com.moneytrail.core.web.exception.GlobalExceptionHandler;
import com.moneytrail.core.web.exception.ProblemDetailsFactory;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

@WebMvcTest(controllers = {
    NetworkController.class,
    TraceController.class,
    CaseController.class,
    TransactionController.class
})
@Import({
    SecurityConfig.class,
    CorsConfig.class,
    GlobalExceptionHandler.class,
    ProblemDetailsFactory.class,
    RestAuthenticationEntryPoint.class,
    RestAccessDeniedHandler.class,
    JwtAuthenticationFilter.class
})
class Phase7HttpContractWebMvcTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @MockitoBean
    private JwtService jwtService;

    @MockitoBean
    private TokenBlacklistService tokenBlacklistService;

    @MockitoBean
    private CustomUserDetailsService userDetailsService;

    @MockitoBean
    private EventStreamService eventStreamService;

    @MockitoBean
    private AuthService authService;

    @MockitoBean
    private DashboardService dashboardService;

    @MockitoBean
    private TransactionService transactionService;

    @MockitoBean
    private SimulationService simulationService;

    @MockitoBean
    private HealthService healthService;

    @MockitoBean
    private PublicDemoService publicDemoService;

    @MockitoBean
    private AuditLogService auditLogService;

    @MockitoBean
    private TransactionRepository transactionRepository;

    @MockitoBean
    private AccountRepository accountRepository;

    @MockitoBean
    private CustomerRepository customerRepository;

    @MockitoBean
    private SimulationScenarioRepository simulationScenarioRepository;

    @MockitoBean
    private InvestigationRepository investigationRepository;

    @MockitoBean
    private GraphStore graphStore;

    @MockitoBean
    private TraceService traceService;

    @MockitoBean
    private CaseService caseService;

    @BeforeEach
    void stubPhase7Services() {
        NetworkGraphResponse.NetworkNode node = new NetworkGraphResponse.NetworkNode(
            UUID.randomUUID(),
            "ACCT-001",
            "CHECKING",
            new BigDecimal("42.00"),
            "MEDIUM",
            true,
            1,
            1,
            2
        );
        NetworkGraphResponse.NetworkEdge edge = new NetworkGraphResponse.NetworkEdge(
            UUID.randomUUID(),
            "ACCT-001",
            "ACCT-002",
            "ACCT-001",
            "ACCT-002",
            new BigDecimal("100.00"),
            "USD",
            Instant.parse("2026-01-01T00:00:00Z"),
            new BigDecimal("15.00"),
            false,
            true
        );
        NetworkGraphResponse graph = new NetworkGraphResponse(
            "networkx", 1, 1, List.of(node), List.of(edge));
        when(graphStore.graph(any(GraphQuery.class))).thenReturn(graph);
        when(graphStore.rebuild()).thenReturn(
            new GraphRebuildResponse("SYNCED", "networkx", 1, 1, true));

        when(traceService.trace(any(TraceRequest.class))).thenReturn(new TraceResponse(
            "TRACE-A",
            null,
            3,
            new BigDecimal("100.00"),
            0,
            0,
            new BigDecimal("0.00"),
            new BigDecimal("0.00"),
            new BigDecimal("0.00"),
            List.of(),
            List.of(),
            List.of(),
            List.of(),
            List.of(),
            List.of()
        ));

        CaseResponse mockCase = new CaseResponse(
            UUID.randomUUID(),
            "CASE-1",
            "CASE-1",
            "Trace evidence",
            "Attach trace evidence",
            "OPEN",
            "HIGH",
            false,
            Instant.parse("2026-01-01T00:00:00Z")
        );
        when(caseService.create(any(CaseRequest.class))).thenReturn(mockCase);
        when(caseService.create(any(CaseRequest.class), any(), any(), any())).thenReturn(mockCase);

        when(transactionService.createBatch(any(BatchTransactionRequest.class))).thenReturn(
            new BatchTransactionResponse(1, 1, List.of()));
    }

    @TestConfiguration
    @EnableConfigurationProperties(CorsProperties.class)
    static class TestPropsConfig {
        @org.springframework.context.annotation.Bean
        CorsProperties corsProperties() {
            return new CorsProperties(List.of("http://localhost:3001"));
        }
    }

    @Test
    void networkGraphEndpointReturnsJsonContract() throws Exception {
        MvcResult result = mockMvc.perform(get("/api/v1/network/graph")
                .param("limit", "25")
                .with(authentication()))
            .andExpect(status().isOk())
            .andReturn();

        JsonNode body = objectMapper.readTree(result.getResponse().getContentAsString());
        org.junit.jupiter.api.Assertions.assertTrue(body.has("nodes"), "Missing nodes field");
        org.junit.jupiter.api.Assertions.assertTrue(body.has("edges") || body.has("links"), "Missing edges/links field");

        JsonNode firstNode = body.path("nodes").isEmpty() ? null : body.path("nodes").get(0);
        org.junit.jupiter.api.Assertions.assertNotNull(firstNode, "Graph should expose at least one node");
        org.junit.jupiter.api.Assertions.assertTrue(
            hasAny(firstNode, "id", "accountId", "accountNumber"), "Node is missing an identifier");
        org.junit.jupiter.api.Assertions.assertTrue(
            hasAny(firstNode, "riskScore", "risk_score", "riskTier", "risk_tier"), "Node is missing risk metadata");
        org.junit.jupiter.api.Assertions.assertTrue(
            hasAny(firstNode, "inDegree", "in_degree", "degree", "outDegree", "out_degree"),
            "Node is missing degree metadata");
    }

    @Test
    void networkRebuildEndpointReturnsJsonContract() throws Exception {
        MvcResult result = mockMvc.perform(post("/api/v1/network/rebuild")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{}")
                .with(authentication()))
            .andExpect(contractResult -> org.junit.jupiter.api.Assertions.assertTrue(
                isSuccess(contractResult), "Expected 200/202 from network rebuild"))
            .andReturn();

        JsonNode body = objectMapper.readTree(result.getResponse().getContentAsString());
        org.junit.jupiter.api.Assertions.assertTrue(body.isObject(), "Rebuild response should be a JSON object");
    }

    @Test
    void networkExpansionEndpointReturnsJsonContract() throws Exception {
        MvcResult result = mockMvc.perform(get("/api/v1/network")
                .param("accountId", "ACCT-EXPAND")
                .param("limit", "25")
                .with(authentication()))
            .andExpect(status().isOk())
            .andReturn();

        JsonNode body = objectMapper.readTree(result.getResponse().getContentAsString());
        org.junit.jupiter.api.Assertions.assertTrue(body.has("nodes"), "Missing nodes field");
        org.junit.jupiter.api.Assertions.assertTrue(body.has("edges") || body.has("links"), "Missing edges/links field");
    }

    @Test
    void traceEndpointReturnsJsonContract() throws Exception {
        MvcResult result = mockMvc.perform(post("/api/v1/investigations/trace")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"sourceAccount\":\"TRACE-A\",\"maxDepth\":3,\"minAmount\":100}")
                .with(authentication()))
            .andExpect(status().isOk())
            .andReturn();

        JsonNode body = objectMapper.readTree(result.getResponse().getContentAsString());
        org.junit.jupiter.api.Assertions.assertTrue(
            hasAny(body, "grossVolume", "gross_volume"), "Missing gross volume");
        org.junit.jupiter.api.Assertions.assertTrue(
            hasAny(body, "uniqueTransactionSum", "unique_transaction_sum", "uniqueSum"),
            "Missing unique transaction sum");
        org.junit.jupiter.api.Assertions.assertTrue(
            hasAny(body, "estimatedFundFlow", "estimated_fund_flow", "estimatedFlow"),
            "Missing estimated fund flow");
        org.junit.jupiter.api.Assertions.assertTrue(
            hasAny(body, "cycles", "circularTransfers", "circular_transfers"), "Missing cycles");
        org.junit.jupiter.api.Assertions.assertTrue(
            hasAny(body, "intermediaries", "intermediaryAccounts", "intermediary_accounts"),
            "Missing intermediaries");
        org.junit.jupiter.api.Assertions.assertTrue(
            hasAny(body, "repeatedTransfers", "repeated_transfers"), "Missing repeated transfers");
        org.junit.jupiter.api.Assertions.assertTrue(hasAny(body, "paths", "chains"), "Missing paths/chains");
    }

    @Test
    void batchTransactionsEndpointReturnsJsonContract() throws Exception {
        MvcResult result = mockMvc.perform(post("/api/v1/transactions/batch")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"transactions\":[{\"idempotencyKey\":\"BATCH-1\","
                    + "\"senderAccountNumber\":\"BATCH-A\",\"receiverAccountNumber\":\"BATCH-B\","
                    + "\"amount\":100,\"currency\":\"USD\",\"txTimestamp\":\"2026-01-01T00:00:00Z\","
                    + "\"isSynthetic\":true}]}")
                .with(authentication()))
            .andExpect(contractResult -> org.junit.jupiter.api.Assertions.assertTrue(
                isSuccess(contractResult), "Expected 200/201 from transaction batch"))
            .andReturn();

        JsonNode body = objectMapper.readTree(result.getResponse().getContentAsString());
        org.junit.jupiter.api.Assertions.assertTrue(body.isObject(), "Batch response should be a JSON object");
    }

    @Test
    void casesEndpointReturnsJsonContract() throws Exception {
        MvcResult result = mockMvc.perform(post("/api/v1/cases")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"Trace evidence\",\"description\":\"Attach trace evidence\","
                    + "\"priority\":\"HIGH\"}")
                .with(authentication()))
            .andExpect(contractResult -> org.junit.jupiter.api.Assertions.assertTrue(
                isSuccess(contractResult), "Expected 200/201 from case creation"))
            .andReturn();

        JsonNode body = objectMapper.readTree(result.getResponse().getContentAsString());
        org.junit.jupiter.api.Assertions.assertTrue(
            hasAny(body, "id", "caseId", "caseNumber"), "Case response is missing an identifier");
    }

    private static boolean isSuccess(MvcResult result) {
        int status = result.getResponse().getStatus();
        return status >= 200 && status < 300;
    }

    private static boolean hasAny(JsonNode node, String... fieldNames) {
        for (String fieldName : fieldNames) {
            if (node.has(fieldName)) {
                return true;
            }
        }
        return false;
    }

    private static RequestPostProcessor authentication() {
        UserPrincipal investigator = new UserPrincipal(
            UUID.randomUUID(), "investigator1", "investigator@example.com", "hash", com.moneytrail.core.domain.RoleName.INVESTIGATOR, true
        );
        return SecurityMockMvcRequestPostProcessors.authentication(
            new UsernamePasswordAuthenticationToken(investigator, null, investigator.getAuthorities())
        );
    }
}
