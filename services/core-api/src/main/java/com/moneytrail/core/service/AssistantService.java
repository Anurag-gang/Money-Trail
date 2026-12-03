package com.moneytrail.core.service;

import com.moneytrail.core.config.AppInternalProperties;
import com.moneytrail.core.domain.Account;
import com.moneytrail.core.domain.DetectionResult;
import com.moneytrail.core.domain.Investigation;
import com.moneytrail.core.domain.Transaction;
import com.moneytrail.core.repository.AccountRepository;
import com.moneytrail.core.repository.DetectionResultRepository;
import com.moneytrail.core.repository.InvestigationRepository;
import com.moneytrail.core.repository.TransactionRepository;
import com.moneytrail.core.security.UserPrincipal;
import com.moneytrail.core.web.dto.AssistantRequest;
import com.moneytrail.core.web.dto.AssistantResponse;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.client.RestClient;

@Service
public class AssistantService {

    private static final Logger log = LoggerFactory.getLogger(AssistantService.class);
    private static final Pattern CASE_NUMBER_PATTERN = Pattern.compile("CASE-[A-Z0-9]+");
    private static final Pattern UUID_PATTERN = Pattern.compile(
        "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"
    );
    private static final Pattern ACCOUNT_TOKEN_PATTERN = Pattern.compile("[A-Z][A-Z0-9_-]{3,}");

    private final AccountRepository accountRepository;
    private final TransactionRepository transactionRepository;
    private final DetectionResultRepository detectionResultRepository;
    private final InvestigationRepository investigationRepository;
    private final AuditLogService auditLogService;
    private final AppInternalProperties internalProperties;
    private final RestClient restClient;

    public AssistantService(
        AccountRepository accountRepository,
        TransactionRepository transactionRepository,
        DetectionResultRepository detectionResultRepository,
        InvestigationRepository investigationRepository,
        AuditLogService auditLogService,
        AppInternalProperties internalProperties
    ) {
        this.accountRepository = accountRepository;
        this.transactionRepository = transactionRepository;
        this.detectionResultRepository = detectionResultRepository;
        this.investigationRepository = investigationRepository;
        this.auditLogService = auditLogService;
        this.internalProperties = internalProperties;
        this.restClient = RestClient.builder().build();
    }

    @Transactional
    public AssistantResponse chat(
        AssistantRequest request,
        UserPrincipal principal,
        String ipAddress,
        String userAgent
    ) {
        String message = request.message().trim();
        List<String> referenced = new ArrayList<>();
        Map<String, Object> context = new LinkedHashMap<>();

        // 1. Grounded lookup: Cases
        Matcher caseMatcher = CASE_NUMBER_PATTERN.matcher(message);
        if (caseMatcher.find()) {
            String caseNum = caseMatcher.group();
            investigationRepository.findByCaseNumber(caseNum).ifPresent(inv -> {
                referenced.add(inv.getCaseNumber());
                context.put("case", Map.of(
                    "id", inv.getId().toString(),
                    "caseNumber", inv.getCaseNumber(),
                    "title", inv.getTitle(),
                    "status", inv.getStatus(),
                    "priority", inv.getPriority(),
                    "description", inv.getDescription() != null ? inv.getDescription() : ""
                ));
            });
        }
        if (request.caseId() != null && !request.caseId().isBlank()) {
            try {
                investigationRepository.findById(UUID.fromString(request.caseId().trim())).ifPresent(inv -> {
                    referenced.add(inv.getCaseNumber());
                    context.put("case", Map.of(
                        "id", inv.getId().toString(),
                        "caseNumber", inv.getCaseNumber(),
                        "title", inv.getTitle(),
                        "status", inv.getStatus(),
                        "priority", inv.getPriority(),
                        "description", inv.getDescription() != null ? inv.getDescription() : ""
                    ));
                });
            } catch (IllegalArgumentException ignored) {
                // ignore invalid UUID
            }
        }

        // 2. Grounded lookup: Detection Result by UUID
        Matcher uuidMatcher = UUID_PATTERN.matcher(message);
        while (uuidMatcher.find()) {
            try {
                UUID detId = UUID.fromString(uuidMatcher.group());
                detectionResultRepository.findById(detId).ifPresent(det -> {
                    referenced.add(det.getId().toString());
                    context.put("detectionResult", Map.of(
                        "id", det.getId().toString(),
                        "accountNumber", det.getAccount().getAccountNumber(),
                        "riskScore", det.getRiskScore(),
                        "severity", det.getSeverity(),
                        "triggeredRules", det.getTriggeredRules()
                    ));
                });
            } catch (IllegalArgumentException ignored) {
                // ignore
            }
        }

        // 3. Grounded lookup: Account tokens
        List<String> candidateAccounts = new ArrayList<>();
        if (request.accountNumber() != null && !request.accountNumber().isBlank()) {
            candidateAccounts.add(request.accountNumber().trim());
        }
        Matcher acctMatcher = ACCOUNT_TOKEN_PATTERN.matcher(message);
        while (acctMatcher.find()) {
            String token = acctMatcher.group();
            if (!token.startsWith("CASE-")) {
                candidateAccounts.add(token);
            }
        }
        for (String acctNum : candidateAccounts) {
            Account acct = accountRepository.findByAccountNumber(acctNum).orElse(null);
            if (acct != null) {
                referenced.add(acct.getAccountNumber());
                List<Transaction> acctTxs = transactionRepository.findAllWithAccountsOrderByTxTimestampAsc().stream()
                    .filter(tx -> tx.getSenderAccount().getAccountNumber().equals(acct.getAccountNumber())
                        || tx.getReceiverAccount().getAccountNumber().equals(acct.getAccountNumber()))
                    .limit(10)
                    .toList();
                BigDecimal totalVol = acctTxs.stream()
                    .map(Transaction::getAmount)
                    .reduce(BigDecimal.ZERO, BigDecimal::add);
                context.put("account_" + acct.getAccountNumber(), Map.of(
                    "accountNumber", acct.getAccountNumber(),
                    "riskTier", acct.getRiskTier(),
                    "riskScore", acct.getRiskScore(),
                    "transactionCount", acctTxs.size(),
                    "observedVolume", totalVol,
                    "isSynthetic", acct.isSynthetic()
                ));
            }
        }

        // 4. Add latest summary stats for general queries
        long totalTx = transactionRepository.count();
        long totalAlerts = detectionResultRepository.count();
        List<DetectionResult> latestDetections = detectionResultRepository
            .findAll(PageRequest.of(0, 5, Sort.by(Sort.Direction.DESC, "detectedAt")))
            .getContent();
        context.put("platformStats", Map.of(
            "totalTransactions", totalTx,
            "totalDetectionResults", totalAlerts,
            "recentSeverities", latestDetections.stream().map(DetectionResult::getSeverity).toList()
        ));

        // 5. Try Intelligence API (Ollama) first, fallback to grounded synthesis
        String modelUsed = "moneytrail-grounded";
        String reply = null;
        Map<String, Object> ollamaResponse = tryOllamaChat(message, context);
        if (ollamaResponse != null && ollamaResponse.get("reply") instanceof String r && !r.isBlank()) {
            reply = r;
            if (ollamaResponse.get("model") instanceof String m && !m.isBlank()) {
                modelUsed = m;
            }
        }

        if (reply == null) {
            reply = synthesizeGroundedReply(message, referenced, context);
        }

        auditLogService.record(new AuditLogService.AuditCommand(
            principal != null ? principal.getId() : null,
            principal != null ? principal.getUsername() : "system",
            principal != null ? principal.getRole().name() : "ANALYST",
            "ASSISTANT_QUERY",
            "assistant",
            referenced.isEmpty() ? "general" : String.join(",", referenced),
            "SUCCESS",
            ipAddress,
            userAgent,
            Map.of("model", modelUsed, "referencedCount", referenced.size())
        ));

        return new AssistantResponse(
            reply,
            modelUsed,
            true,
            referenced,
            context,
            Instant.now()
        );
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> tryOllamaChat(String message, Map<String, Object> context) {
        String baseUrl = internalProperties.intelligenceApiUrl();
        if (baseUrl == null || baseUrl.isBlank()) {
            return null;
        }
        try {
            return restClient.post()
                .uri(baseUrl + "/internal/v1/assistant/chat")
                .header("X-Internal-Token", internalProperties.serviceToken())
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("message", message, "context", context))
                .retrieve()
                .body(Map.class);
        } catch (Exception ex) {
            log.debug("Intelligence API Ollama chat unavailable, using grounded synthesis: {}", ex.getMessage());
            return null;
        }
    }

    @SuppressWarnings("unchecked")
    private String synthesizeGroundedReply(
        String message,
        List<String> referenced,
        Map<String, Object> context
    ) {
        StringBuilder sb = new StringBuilder();
        sb.append("Grounded Intelligence Summary (synthetic/research data only — never establishes criminal conduct):\n\n");

        if (context.get("case") instanceof Map<?, ?> c) {
            sb.append("• Investigation Case ").append(c.get("caseNumber"))
                .append(" [").append(c.get("status")).append(", Priority: ").append(c.get("priority")).append("]: ")
                .append(c.get("title")).append(". ");
            if (c.get("description") != null && !String.valueOf(c.get("description")).isBlank()) {
                sb.append("Summary: ").append(c.get("description")).append(" ");
            }
            sb.append("\n");
        }

        if (context.get("detectionResult") instanceof Map<?, ?> d) {
            sb.append("• Detection Result ").append(d.get("id"))
                .append(" on account ").append(d.get("accountNumber"))
                .append(": Risk Score ").append(d.get("riskScore"))
                .append(" (").append(d.get("severity")).append("), Triggered Rules: ")
                .append(d.get("triggeredRules")).append(".\n");
        }

        for (Map.Entry<String, Object> entry : context.entrySet()) {
            if (entry.getKey().startsWith("account_") && entry.getValue() instanceof Map<?, ?> a) {
                sb.append("• Account ").append(a.get("accountNumber"))
                    .append(": Risk Tier ").append(a.get("riskTier"))
                    .append(" (Score ").append(a.get("riskScore")).append("), ")
                    .append(a.get("transactionCount")).append(" observed transactions totaling $")
                    .append(a.get("observedVolume")).append(".\n");
            }
        }

        if (referenced.isEmpty()) {
            Map<String, Object> stats = (Map<String, Object>) context.get("platformStats");
            sb.append("• Platform state: ").append(stats.get("totalTransactions"))
                .append(" transactions and ").append(stats.get("totalDetectionResults"))
                .append(" detection evaluations recorded.\n")
                .append("• Suggested investigative queries: inspect /network for multi-hop clusters, run /investigations/trace to separate Gross vs Unique Flow, or filter /detection for HIGH/CRITICAL alerts.");
        }

        return sb.toString().trim();
    }
}
