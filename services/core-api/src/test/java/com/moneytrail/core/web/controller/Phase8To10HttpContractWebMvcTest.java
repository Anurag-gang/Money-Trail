package com.moneytrail.core.web.controller;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.moneytrail.core.config.CorsConfig;
import com.moneytrail.core.config.CorsProperties;
import com.moneytrail.core.config.JwtProperties;
import com.moneytrail.core.config.SecurityConfig;
import com.moneytrail.core.domain.RoleName;
import com.moneytrail.core.repository.AuditLogRepository;
import com.moneytrail.core.security.CustomUserDetailsService;
import com.moneytrail.core.security.JwtAuthenticationFilter;
import com.moneytrail.core.security.JwtService;
import com.moneytrail.core.security.RestAccessDeniedHandler;
import com.moneytrail.core.security.RestAuthenticationEntryPoint;
import com.moneytrail.core.security.TokenBlacklistService;
import com.moneytrail.core.security.UserPrincipal;
import com.moneytrail.core.service.AssistantService;
import com.moneytrail.core.service.AuditLogService;
import com.moneytrail.core.service.CaseService;
import com.moneytrail.core.service.DetectionService;
import com.moneytrail.core.service.ReportService;
import com.moneytrail.core.web.dto.AssistantResponse;
import com.moneytrail.core.web.dto.DetectionMetricsResponse;
import com.moneytrail.core.web.dto.PageResponse;
import com.moneytrail.core.web.exception.GlobalExceptionHandler;
import com.moneytrail.core.web.exception.ProblemDetailsFactory;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.Pageable;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

@WebMvcTest(controllers = {
    DetectionController.class,
    CaseController.class,
    AssistantController.class,
    ReportController.class,
    AuditLogController.class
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
@EnableConfigurationProperties({JwtProperties.class, CorsProperties.class})
class Phase8To10HttpContractWebMvcTest {

    @Autowired
    private MockMvc mockMvc;

    @MockitoBean
    private DetectionService detectionService;

    @MockitoBean
    private CaseService caseService;

    @MockitoBean
    private AssistantService assistantService;

    @MockitoBean
    private ReportService reportService;

    @MockitoBean
    private AuditLogRepository auditLogRepository;

    @MockitoBean
    private AuditLogService auditLogService;

    @MockitoBean
    private JwtService jwtService;

    @MockitoBean
    private CustomUserDetailsService userDetailsService;

    @MockitoBean
    private TokenBlacklistService tokenBlacklistService;

    private RequestPostProcessor user(RoleName role) {
        UserPrincipal principal = new UserPrincipal(
            UUID.randomUUID(),
            role.name().toLowerCase(),
            role.name().toLowerCase() + "@moneytrail.local",
            "hash",
            role,
            true
        );
        return authentication(new UsernamePasswordAuthenticationToken(
            principal, null, principal.getAuthorities()
        ));
    }

    @Test
    void analystCannotUpdateRuleOrTrainModelOrMutateCasesOrReadAuditLogs() throws Exception {
        UUID ruleId = UUID.randomUUID();
        mockMvc.perform(put("/api/v1/detection/rules/" + ruleId)
                .with(user(RoleName.ANALYST))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"threshold\": 500}"))
            .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/v1/detection/train")
                .with(user(RoleName.ANALYST))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{}"))
            .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/v1/cases")
                .with(user(RoleName.ANALYST))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"Blocked Case\"}"))
            .andExpect(status().isForbidden());

        mockMvc.perform(get("/api/v1/audit-logs")
                .with(user(RoleName.ANALYST)))
            .andExpect(status().isForbidden());
    }

    @Test
    void detectionMetricsAndAssistantAndReportsWorkForAuthenticatedUsers() throws Exception {
        when(detectionService.getMetrics()).thenReturn(new DetectionMetricsResponse(
            UUID.randomUUID(), "v1-hybrid", "HYBRID", Instant.now(),
            0.9, 0.85, 0.87, 0.02,
            new DetectionMetricsResponse.ConfusionMatrix(10, 1, 80, 2),
            Map.of("splitStrategy", "chronological_entity_grouped"),
            93, 11, Map.of("HIGH", 11L)
        ));

        mockMvc.perform(get("/api/v1/detection/metrics").with(user(RoleName.ANALYST)))
            .andExpect(status().isOk())
            .andExpect(content().string(org.hamcrest.Matchers.containsString("chronological_entity_grouped")));

        when(assistantService.chat(any(), any(), any(), any())).thenReturn(new AssistantResponse(
            "Grounded reply", "llama3.2:1b", true, List.of("ACCT-1"), Map.of(), Instant.now()
        ));

        mockMvc.perform(post("/api/v1/assistant/chat")
                .with(user(RoleName.ANALYST))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"message\":\"Summarize ACCT-1\"}"))
            .andExpect(status().isOk())
            .andExpect(content().string(org.hamcrest.Matchers.containsString("Grounded reply")));

        when(reportService.export(eq("account_risk"), eq("pdf"), any(), any(), any(), any(), any()))
            .thenReturn(new ReportService.ExportedReport(
                "%PDF-1.4\n".getBytes(StandardCharsets.US_ASCII), "application/pdf", "account_risk.pdf"
            ));

        mockMvc.perform(get("/api/v1/reports/export?category=account_risk&format=pdf")
                .with(user(RoleName.ANALYST)))
            .andExpect(status().isOk())
            .andExpect(content().contentType(MediaType.APPLICATION_PDF));

        when(auditLogRepository.findAll(any(Pageable.class)))
            .thenReturn(new PageImpl<>(List.of()));

        mockMvc.perform(get("/api/v1/audit-logs").with(user(RoleName.ADMIN)))
            .andExpect(status().isOk());
    }
}
