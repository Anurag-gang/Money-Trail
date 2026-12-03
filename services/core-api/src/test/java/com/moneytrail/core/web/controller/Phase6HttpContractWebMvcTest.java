package com.moneytrail.core.web.controller;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.atLeast;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.moneytrail.core.config.CorsConfig;
import com.moneytrail.core.config.CorsProperties;
import com.moneytrail.core.config.SecurityConfig;
import com.moneytrail.core.domain.Account;
import com.moneytrail.core.domain.Customer;
import com.moneytrail.core.domain.RoleName;
import com.moneytrail.core.domain.SimulationScenario;
import com.moneytrail.core.domain.Transaction;
import com.moneytrail.core.repository.AccountRepository;
import com.moneytrail.core.repository.CustomerRepository;
import com.moneytrail.core.repository.SimulationScenarioRepository;
import com.moneytrail.core.repository.TransactionFilter;
import com.moneytrail.core.repository.TransactionRepository;
import com.moneytrail.core.security.CustomUserDetailsService;
import com.moneytrail.core.security.JwtAuthenticationFilter;
import com.moneytrail.core.security.JwtService;
import com.moneytrail.core.security.RestAccessDeniedHandler;
import com.moneytrail.core.security.RestAuthenticationEntryPoint;
import com.moneytrail.core.security.TokenBlacklistService;
import com.moneytrail.core.security.UserPrincipal;
import com.moneytrail.core.service.AuditLogService;
import com.moneytrail.core.service.AuthService;
import com.moneytrail.core.service.CaseService;
import com.moneytrail.core.service.DashboardService;
import com.moneytrail.core.service.GraphStore;
import com.moneytrail.core.service.HealthService;
import com.moneytrail.core.service.PublicDemoService;
import com.moneytrail.core.service.SimulationService;
import com.moneytrail.core.service.TraceService;
import com.moneytrail.core.service.TransactionService;
import com.moneytrail.core.stream.EventStreamService;
import com.moneytrail.core.web.dto.DashboardMetricsResponse;
import com.moneytrail.core.web.dto.PageResponse;
import com.moneytrail.core.web.exception.GlobalExceptionHandler;
import com.moneytrail.core.web.exception.ProblemDetailsFactory;
import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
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
    SimulationController.class,
    DashboardController.class,
    TransactionController.class
})
@Import({
    SecurityConfig.class,
    CorsConfig.class,
    GlobalExceptionHandler.class,
    ProblemDetailsFactory.class,
    RestAuthenticationEntryPoint.class,
    RestAccessDeniedHandler.class,
    JwtAuthenticationFilter.class,
    SimulationService.class
})
class Phase6HttpContractWebMvcTest {

    private static final List<String> SCENARIOS = List.of(
        "normal",
        "money_mule_network",
        "circular_network",
        "rapid_layering",
        "structuring_like",
        "coordinated_cluster",
        "account_takeover"
    );

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @MockitoBean
    private TransactionService transactionService;

    @MockitoBean
    private AuthService authService;

    @MockitoBean
    private HealthService healthService;

    @MockitoBean
    private PublicDemoService publicDemoService;

    @MockitoBean
    private EventStreamService eventStreamService;

    @MockitoBean
    private JwtService jwtService;

    @MockitoBean
    private TokenBlacklistService tokenBlacklistService;

    @MockitoBean
    private CustomUserDetailsService userDetailsService;

    @MockitoBean
    private AuditLogService auditLogService;

    @MockitoBean
    private DashboardService dashboardService;

    @MockitoBean
    private SimulationScenarioRepository simulationScenarioRepository;

    @MockitoBean
    private AccountRepository accountRepository;

    @MockitoBean
    private CustomerRepository customerRepository;

    @MockitoBean
    private TransactionRepository transactionRepository;

    @MockitoBean
    private GraphStore graphStore;

    @MockitoBean
    private TraceService traceService;

    @MockitoBean
    private CaseService caseService;

    private final Map<UUID, SimulationScenario> scenarios = new ConcurrentHashMap<>();

    @BeforeEach
    void setUpSimulationPersistence() {
        when(simulationScenarioRepository.save(any(SimulationScenario.class)))
            .thenAnswer(invocation -> {
                SimulationScenario scenario = invocation.getArgument(0);
                if (scenario.getId() == null) {
                    scenario.setId(UUID.randomUUID());
                }
                scenarios.put(scenario.getId(), scenario);
                return scenario;
            });
        when(simulationScenarioRepository.findById(any(UUID.class)))
            .thenAnswer(invocation -> Optional.ofNullable(scenarios.get(invocation.getArgument(0))));

        when(accountRepository.findByAccountNumber(anyString())).thenReturn(Optional.empty());
        when(accountRepository.save(any(Account.class))).thenAnswer(invocation -> {
            Account account = invocation.getArgument(0);
            if (account.getId() == null) {
                account.setId(UUID.randomUUID());
            }
            return account;
        });
        when(customerRepository.save(any(Customer.class))).thenAnswer(invocation -> {
            Customer customer = invocation.getArgument(0);
            if (customer.getId() == null) {
                customer.setId(UUID.randomUUID());
            }
            return customer;
        });
        when(transactionRepository.save(any(Transaction.class)))
            .thenAnswer(invocation -> invocation.getArgument(0));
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
    void dashboardSummaryReturnsLiveKpiEnvelope() throws Exception {
        when(dashboardService.summary(any(), any(), any())).thenReturn(
            new DashboardMetricsResponse(
                10L,
                2L,
                1L,
                1L,
                new BigDecimal("125000.00"),
                new BigDecimal("42.50"),
                Map.of("LOW", 6L, "MEDIUM", 2L, "HIGH", 2L),
                0.5,
                List.of(new DashboardMetricsResponse.AlertSummary(
                    UUID.randomUUID().toString(),
                    "Structuring detected",
                    "HIGH",
                    "ACC-1",
                    new BigDecimal("92.00"),
                    "2026-11-29T00:00:00Z"
                )),
                new DashboardMetricsResponse.SystemHealth("UP", "CONFIGURED", "UP", "UP")
            )
        );

        MvcResult result = mockMvc.perform(get("/api/v1/dashboard/summary")
                .param("window", "24h")
                .with(authentication()))
            .andExpect(status().isOk())
            .andReturn();

        JsonNode body = objectMapper.readTree(result.getResponse().getContentAsString());
        for (String field : List.of(
            "totalTransactions",
            "flaggedTransactions",
            "highRiskAccounts",
            "activeInvestigations",
            "totalVolume",
            "averageRiskScore",
            "detectionDistribution",
            "transactionVelocity",
            "recentAlerts",
            "systemHealth"
        )) {
            assertTrue(body.has(field), "Missing dashboard field: " + field);
        }
        assertTrue(body.get("detectionDistribution").isObject());
        assertTrue(body.get("recentAlerts").isArray());
        assertTrue(body.get("systemHealth").has("database"));
        assertTrue(body.get("systemHealth").has("kafka"));
        assertTrue(body.get("systemHealth").has("redis"));
        assertTrue(body.get("systemHealth").has("graphStore"));
    }

    @Test
    void simulationStartAcceptsAllSevenDeterministicScenarios() throws Exception {
        for (String scenario : SCENARIOS) {
            String body = """
                {
                  "accountCount": 10,
                  "txCount": 10,
                  "suspiciousPct": 30,
                  "scenario": "%s",
                  "seed": 7
                }
                """.formatted(scenario);

            MvcResult result = mockMvc.perform(post("/api/v1/simulations/start")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(body)
                    .with(authentication()))
                .andExpect(status().is2xxSuccessful())
                .andReturn();

            JsonNode response = objectMapper.readTree(result.getResponse().getContentAsString());
            String simulationId = firstNonBlank(response, "simulationId", "simulation_id", "id");
            assertTrue(
                simulationId != null && !simulationId.isBlank(),
                "Scenario " + scenario + " did not return a simulation id"
            );
        }
    }

    @Test
    void simulationLifecycleReturnsPauseResumeAndStopStates() throws Exception {
        String simulationId = startSimulation("circular_network", 500, 101, 15, 10);

        JsonNode initial = json(mockMvc.perform(get("/api/v1/simulations/{id}", simulationId)
                .with(authentication()))
            .andExpect(status().isOk())
            .andReturn());
        assertFalse(statusOf(initial).isBlank());

        JsonNode paused = json(mockMvc.perform(post("/api/v1/simulations/{id}/pause", simulationId)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{}")
                .with(authentication()))
            .andExpect(status().is2xxSuccessful())
            .andReturn());
        assertEquals("PAUSED", statusOf(paused));

        JsonNode resumed = json(mockMvc.perform(post("/api/v1/simulations/{id}/resume", simulationId)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{}")
                .with(authentication()))
            .andExpect(status().is2xxSuccessful())
            .andReturn());
        assertTrue(statusOf(resumed).matches("RUNNING|COMPLETED"));

        JsonNode stopped = json(mockMvc.perform(post("/api/v1/simulations/{id}/stop", simulationId)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{}")
                .with(authentication()))
            .andExpect(status().is2xxSuccessful())
            .andReturn());
        assertTrue(statusOf(stopped).matches("STOPPED|COMPLETED"));
    }

    @Test
    void deterministicStartsExposeScenarioIdsForTransactionFiltering() throws Exception {
        when(transactionService.list(
            any(TransactionFilter.class), eq(0), eq(50), eq("txTimestamp"), eq("desc")
        )).thenReturn(new PageResponse<>(List.of(), 0, 50, 0, 0, true, true));

        String firstId = startSimulation("structuring_like", 15, 12345, 20);
        String secondId = startSimulation("structuring_like", 15, 12345, 20);

        for (String simulationId : List.of(firstId, secondId)) {
            mockMvc.perform(get("/api/v1/transactions")
                    .param("scenarioId", simulationId)
                    .param("size", "50")
                    .with(authentication()))
                .andExpect(status().isOk());
        }

        ArgumentCaptor<TransactionFilter> captor = ArgumentCaptor.forClass(TransactionFilter.class);
        verify(transactionService, atLeast(2)).list(
            captor.capture(), eq(0), eq(50), eq("txTimestamp"), eq("desc")
        );
        List<String> capturedScenarioIds = captor.getAllValues().stream()
            .map(filter -> stringValue(fieldValue(filter, "scenarioId")))
            .toList();
        assertTrue(capturedScenarioIds.contains(firstId));
        assertTrue(capturedScenarioIds.contains(secondId));
    }

    private String startSimulation(String scenario, int txCount, long seed, int suspiciousPct)
            throws Exception {
        return startSimulation(scenario, txCount, seed, suspiciousPct, null);
    }

    private String startSimulation(String scenario, int txCount, long seed, int suspiciousPct, Integer speed)
            throws Exception {
        String body = """
            {
              "accountCount": 20,
              "txCount": %d,
              "suspiciousPct": %d,
              "scenario": "%s",
              "seed": %d%s
            }
            """.formatted(
                txCount,
                suspiciousPct,
                scenario,
                seed,
                speed == null ? "" : ",\n              \"speed\": " + speed
            );

        MvcResult result = mockMvc.perform(post("/api/v1/simulations/start")
                .contentType(MediaType.APPLICATION_JSON)
                .content(body)
                .with(authentication()))
            .andExpect(status().is2xxSuccessful())
            .andReturn();

        JsonNode response = objectMapper.readTree(result.getResponse().getContentAsString());
        String simulationId = firstNonBlank(response, "simulationId", "simulation_id", "id");
        assertTrue(simulationId != null && !simulationId.isBlank(), "Missing simulation id");
        return simulationId;
    }

    private JsonNode json(MvcResult result) throws Exception {
        return objectMapper.readTree(result.getResponse().getContentAsString());
    }

    private static String statusOf(JsonNode body) {
        return firstNonBlank(body, "status") == null ? "" : firstNonBlank(body, "status");
    }

    private static String firstNonBlank(JsonNode body, String... names) {
        for (String name : names) {
            JsonNode value = body.get(name);
            if (value != null && value.isValueNode()) {
                String text = value.asText();
                if (!text.isBlank()) {
                    return text;
                }
            }
        }
        return null;
    }

    private static Object fieldValue(Object record, String name) {
        try {
            for (var component : record.getClass().getRecordComponents()) {
                if (component.getName().equals(name)) {
                    return component.getAccessor().invoke(record);
                }
            }
        } catch (ReflectiveOperationException ex) {
            throw new AssertionError("Unable to read " + name, ex);
        }
        throw new AssertionError("Missing " + name + " on " + record.getClass());
    }

    private static String stringValue(Object value) {
        return value == null ? null : value.toString();
    }

    private static RequestPostProcessor authentication() {
        UserPrincipal investigator = new UserPrincipal(
            UUID.randomUUID(), "investigator1", "investigator@example.com", "hash", RoleName.INVESTIGATOR, true
        );
        return SecurityMockMvcRequestPostProcessors.authentication(
            new UsernamePasswordAuthenticationToken(investigator, null, investigator.getAuthorities())
        );
    }
}
