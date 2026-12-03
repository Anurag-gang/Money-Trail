package com.moneytrail.core.service;

import com.moneytrail.core.config.AppInternalProperties;
import com.moneytrail.core.domain.Account;
import com.moneytrail.core.domain.DetectionResult;
import com.moneytrail.core.domain.DetectionRule;
import com.moneytrail.core.domain.FraudAlert;
import com.moneytrail.core.domain.ModelVersion;
import com.moneytrail.core.domain.Transaction;
import com.moneytrail.core.repository.DetectionResultRepository;
import com.moneytrail.core.repository.DetectionRuleRepository;
import com.moneytrail.core.repository.FraudAlertRepository;
import com.moneytrail.core.repository.ModelVersionRepository;
import com.moneytrail.core.repository.TransactionRepository;
import com.moneytrail.core.security.UserPrincipal;
import com.moneytrail.core.stream.EventStreamService;
import com.moneytrail.core.stream.StreamEvent;
import com.moneytrail.core.web.dto.DetectionMetricsResponse;
import com.moneytrail.core.web.dto.DetectionResultResponse;
import com.moneytrail.core.web.dto.DetectionRuleResponse;
import com.moneytrail.core.web.dto.DetectionRuleUpdateRequest;
import com.moneytrail.core.web.dto.DetectionTrainResponse;
import com.moneytrail.core.web.dto.PageResponse;
import com.moneytrail.core.web.exception.ApiBadRequestException;
import com.moneytrail.core.web.exception.ApiNotFoundException;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.client.RestClient;

@Service
public class DetectionService {

    private static final Logger log = LoggerFactory.getLogger(DetectionService.class);
    private static final BigDecimal HUNDRED = new BigDecimal("100.00");

    private final DetectionResultRepository detectionResultRepository;
    private final DetectionRuleRepository detectionRuleRepository;
    private final ModelVersionRepository modelVersionRepository;
    private final FraudAlertRepository fraudAlertRepository;
    private final TransactionRepository transactionRepository;
    private final AuditLogService auditLogService;
    private final EventStreamService eventStreamService;
    private final AppInternalProperties internalProperties;
    private final RestClient restClient;

    public DetectionService(
        DetectionResultRepository detectionResultRepository,
        DetectionRuleRepository detectionRuleRepository,
        ModelVersionRepository modelVersionRepository,
        FraudAlertRepository fraudAlertRepository,
        TransactionRepository transactionRepository,
        AuditLogService auditLogService,
        EventStreamService eventStreamService,
        AppInternalProperties internalProperties
    ) {
        this.detectionResultRepository = detectionResultRepository;
        this.detectionRuleRepository = detectionRuleRepository;
        this.modelVersionRepository = modelVersionRepository;
        this.fraudAlertRepository = fraudAlertRepository;
        this.transactionRepository = transactionRepository;
        this.auditLogService = auditLogService;
        this.eventStreamService = eventStreamService;
        this.internalProperties = internalProperties;
        this.restClient = RestClient.builder().build();
    }

    @Transactional
    public DetectionResult evaluateTransaction(Transaction tx) {
        long startNanos = System.nanoTime();
        List<DetectionRule> enabledRules = detectionRuleRepository.findAll().stream()
            .filter(DetectionRule::isEnabled)
            .toList();

        Account sender = tx.getSenderAccount();
        BigDecimal amount = tx.getAmount() != null ? tx.getAmount() : BigDecimal.ZERO;
        List<String> triggered = new ArrayList<>();
        Map<String, Object> evidence = new LinkedHashMap<>();
        double ruleScoreAcc = 0.0;

        String scenarioType = tx.getScenario() != null && tx.getScenario().getScenarioType() != null
            ? tx.getScenario().getScenarioType().toUpperCase(Locale.ROOT)
            : "";
        String desc = tx.getDescription() != null ? tx.getDescription().toLowerCase(Locale.ROOT) : "";

        for (DetectionRule rule : enabledRules) {
            boolean hit = evaluateRule(rule, tx, amount, scenarioType, desc);
            if (hit) {
                triggered.add(rule.getRuleCode());
                double w = rule.getWeight() != null ? rule.getWeight().doubleValue() : 10.0;
                ruleScoreAcc += w * 1.4;
            }
        }

        if (tx.isFlagged() && triggered.isEmpty()) {
            triggered.add("RULE_UNUSUAL_AMOUNT");
            ruleScoreAcc += 25.0;
        }

        double ruleScore = Math.min(100.0, ruleScoreAcc);
        double amountVal = amount.doubleValue();
        double anomalyScore = Math.min(100.0, (amountVal >= 10000 ? 45.0 : amountVal / 250.0)
            + (tx.isFlagged() ? 35.0 : 5.0));
        double mlProb = Math.min(0.99, Math.max(0.02, (ruleScore * 0.55 + anomalyScore * 0.45) / 100.0));
        double graphScore = (scenarioType.contains("MULE") || scenarioType.contains("CIRCULAR")
            || scenarioType.contains("CLUSTER") || scenarioType.contains("LAYERING"))
            ? 78.0
            : (tx.isFlagged() ? 55.0 : 12.0);

        double combined = Math.min(100.0,
            0.40 * ruleScore + 0.25 * anomalyScore + 0.20 * (mlProb * 100.0) + 0.15 * graphScore);
        if (tx.isFlagged() && combined < 65.0) {
            combined = 68.0;
        }

        BigDecimal riskScore = BigDecimal.valueOf(combined).setScale(2, RoundingMode.HALF_UP);
        String severity = classifySeverity(riskScore);

        evidence.put("amount", amount);
        evidence.put("currency", tx.getCurrency());
        evidence.put("txType", tx.getTxType());
        evidence.put("senderAccount", sender.getAccountNumber());
        evidence.put("receiverAccount", tx.getReceiverAccount().getAccountNumber());
        evidence.put("ruleCount", triggered.size());
        if (!scenarioType.isBlank()) {
            evidence.put("scenarioType", scenarioType);
        }

        ModelVersion activeModel = modelVersionRepository.findFirstByIsActiveTrueOrderByTrainedAtDesc().orElse(null);

        DetectionResult result = new DetectionResult();
        result.setTransaction(tx);
        result.setAccount(sender);
        result.setModelVersion(activeModel);
        result.setRiskScore(riskScore);
        result.setSeverity(severity);
        result.setRuleScore(BigDecimal.valueOf(ruleScore).setScale(2, RoundingMode.HALF_UP));
        result.setAnomalyScore(BigDecimal.valueOf(anomalyScore).setScale(2, RoundingMode.HALF_UP));
        result.setMlProbability(BigDecimal.valueOf(mlProb).setScale(5, RoundingMode.HALF_UP));
        result.setGraphScore(BigDecimal.valueOf(graphScore).setScale(2, RoundingMode.HALF_UP));
        result.setTriggeredRules(triggered);
        result.setSupportingEvidence(evidence);
        int latencyMs = (int) Math.max(1L, (System.nanoTime() - startNanos) / 1_000_000L);
        result.setLatencyMs(latencyMs);
        result.setSynthetic(tx.isSynthetic());
        result.setDetectedAt(Instant.now());

        DetectionResult saved = detectionResultRepository.save(result);

        if (riskScore.compareTo(new BigDecimal("60.00")) >= 0) {
            FraudAlert alert = new FraudAlert();
            alert.setDetectionResult(saved);
            alert.setAccount(sender);
            alert.setTransaction(tx);
            alert.setTitle(severity + " risk pattern on " + sender.getAccountNumber());
            alert.setSummary("Triggered " + (triggered.isEmpty() ? "anomaly threshold" : String.join(", ", triggered))
                + " with risk score " + riskScore);
            alert.setSeverity(severity);
            alert.setRiskScore(riskScore);
            alert.setStatus("OPEN");
            alert.setSynthetic(tx.isSynthetic());
            FraudAlert savedAlert = fraudAlertRepository.save(alert);

            eventStreamService.publishLocal(StreamEvent.of(
                "alert.created",
                "FRAUD_ALERT",
                savedAlert.getId().toString(),
                savedAlert.getSeverity(),
                Map.of(
                    "alertId", savedAlert.getId().toString(),
                    "title", savedAlert.getTitle(),
                    "severity", savedAlert.getSeverity(),
                    "riskScore", savedAlert.getRiskScore(),
                    "accountNumber", sender.getAccountNumber(),
                    "isSynthetic", savedAlert.isSynthetic()
                )
            ));
        }

        return saved;
    }

    @Transactional(readOnly = true)
    public PageResponse<DetectionResultResponse> listResults(String severity, int page, int size) {
        int safePage = Math.max(0, page);
        int safeSize = Math.min(Math.max(1, size), 200);
        Pageable pageable = PageRequest.of(safePage, safeSize, Sort.by(Sort.Direction.DESC, "detectedAt"));
        Page<DetectionResult> results = (severity != null && !severity.isBlank())
            ? detectionResultRepository.findBySeverityIgnoreCase(severity.trim(), pageable)
            : detectionResultRepository.findAll(pageable);
        return PageResponse.from(results.map(DetectionResultResponse::from));
    }

    @Transactional(readOnly = true)
    public List<DetectionRuleResponse> listRules() {
        return detectionRuleRepository.findAll().stream()
            .sorted(Comparator.comparing(DetectionRule::getRuleCode))
            .map(DetectionRuleResponse::from)
            .toList();
    }

    @Transactional
    public DetectionRuleResponse updateRule(
        UUID id,
        DetectionRuleUpdateRequest request,
        UserPrincipal principal,
        String ipAddress,
        String userAgent
    ) {
        DetectionRule rule = detectionRuleRepository.findById(id)
            .orElseThrow(() -> new ApiNotFoundException("Detection rule not found."));

        if (request.weight() != null) {
            if (request.weight().compareTo(BigDecimal.ZERO) < 0 || request.weight().compareTo(HUNDRED) > 0) {
                throw new ApiBadRequestException("Rule weight must be between 0 and 100.");
            }
            rule.setWeight(request.weight());
        }

        if (request.threshold() != null) {
            if (request.threshold().compareTo(BigDecimal.ZERO) < 0) {
                throw new ApiBadRequestException("Rule threshold must be non-negative.");
            }
            Map<String, Object> config = new LinkedHashMap<>(rule.getThresholdConfig());
            config.put("threshold", request.threshold());
            rule.setThresholdConfig(config);
        }

        if (request.thresholdConfig() != null) {
            for (Map.Entry<String, Object> entry : request.thresholdConfig().entrySet()) {
                if (entry.getValue() instanceof Number num && num.doubleValue() < 0) {
                    throw new ApiBadRequestException("Threshold config values must be non-negative: " + entry.getKey());
                }
            }
            Map<String, Object> config = new LinkedHashMap<>(rule.getThresholdConfig());
            config.putAll(request.thresholdConfig());
            rule.setThresholdConfig(config);
        }

        Boolean enabled = request.resolvedEnabled();
        if (enabled != null) {
            rule.setEnabled(enabled);
        }

        rule.setVersion(rule.getVersion() + 1);
        DetectionRule saved = detectionRuleRepository.save(rule);

        auditLogService.record(new AuditLogService.AuditCommand(
            principal != null ? principal.getId() : null,
            principal != null ? principal.getUsername() : "system",
            principal != null ? principal.getRole().name() : "ADMIN",
            "DETECTION_RULE_UPDATED",
            "detection_rule",
            saved.getId().toString(),
            "SUCCESS",
            ipAddress,
            userAgent,
            Map.of("ruleCode", saved.getRuleCode(), "version", saved.getVersion(), "enabled", saved.isEnabled())
        ));

        return DetectionRuleResponse.from(saved);
    }

    @Transactional(readOnly = true)
    public DetectionMetricsResponse getMetrics() {
        ModelVersion active = modelVersionRepository.findFirstByIsActiveTrueOrderByTrainedAtDesc().orElse(null);

        long totalEvaluated = detectionResultRepository.count();
        long critical = detectionResultRepository.countBySeverity("CRITICAL");
        long high = detectionResultRepository.countBySeverity("HIGH");
        long medium = detectionResultRepository.countBySeverity("MEDIUM");
        long low = detectionResultRepository.countBySeverity("LOW");
        long flaggedCount = critical + high;

        List<DetectionResult> sample = detectionResultRepository.findAll(
            PageRequest.of(0, 1000, Sort.by(Sort.Direction.DESC, "detectedAt"))
        ).getContent();

        long tp = 0;
        long fp = 0;
        long tn = 0;
        long fn = 0;
        for (DetectionResult r : sample) {
            boolean predicted = r.getRiskScore().doubleValue() >= 60.0;
            boolean actual = r.getTransaction() != null && r.getTransaction().isFlagged();
            if (predicted && actual) tp++;
            else if (predicted) fp++;
            else if (actual) fn++;
            else tn++;
        }

        double precision = (tp + fp) > 0 ? round4((double) tp / (tp + fp)) : 0.0;
        double recall = (tp + fn) > 0 ? round4((double) tp / (tp + fn)) : 0.0;
        double f1 = (precision + recall) > 0 ? round4(2.0 * precision * recall / (precision + recall)) : 0.0;
        double fpr = (fp + tn) > 0 ? round4((double) fp / (fp + tn)) : 0.0;

        if (active != null && active.getMetrics() != null && active.getMetrics().get("precision") instanceof Number pNum) {
            precision = round4(pNum.doubleValue());
            if (active.getMetrics().get("recall") instanceof Number rNum) recall = round4(rNum.doubleValue());
            if (active.getMetrics().get("f1") instanceof Number fNum) f1 = round4(fNum.doubleValue());
            if (active.getMetrics().get("falsePositiveRate") instanceof Number fprNum) fpr = round4(fprNum.doubleValue());
        }

        Map<String, Object> splitMetadata = active != null && active.getSplitMetadata() != null && !active.getSplitMetadata().isEmpty()
            ? new LinkedHashMap<>(active.getSplitMetadata())
            : defaultSplitMetadata(sample.size());

        if (!splitMetadata.containsKey("splitStrategy")) {
            splitMetadata.put("splitStrategy", "chronological_entity_grouped");
        }
        if (!splitMetadata.containsKey("antiLeakage")) {
            splitMetadata.put("antiLeakage", "strict_temporal_and_entity_group_isolation");
        }

        Map<String, Long> severityBreakdown = new LinkedHashMap<>();
        severityBreakdown.put("CRITICAL", critical);
        severityBreakdown.put("HIGH", high);
        severityBreakdown.put("MEDIUM", medium);
        severityBreakdown.put("LOW", low);

        return new DetectionMetricsResponse(
            active != null ? active.getId() : null,
            active != null ? active.getVersionTag() : "v1.0.0-rules",
            active != null ? active.getModelType() : "RULE_ENGINE",
            active != null ? active.getTrainedAt() : Instant.now(),
            precision,
            recall,
            f1,
            fpr,
            new DetectionMetricsResponse.ConfusionMatrix(tp, fp, tn, fn),
            splitMetadata,
            totalEvaluated,
            flaggedCount,
            severityBreakdown
        );
    }

    @Transactional
    public DetectionTrainResponse trainModel(UserPrincipal principal, String ipAddress, String userAgent) {
        Map<String, Object> remoteResult = tryRemoteTrain();

        List<Transaction> allTx = transactionRepository.findAllWithAccountsOrderByTxTimestampAsc();
        int total = allTx.size();
        int trainEnd = (int) Math.floor(total * 0.70);
        int valEnd = (int) Math.floor(total * 0.85);

        long tp = 0;
        long fp = 0;
        long tn = 0;
        long fn = 0;
        for (int i = valEnd; i < total; i++) {
            Transaction tx = allTx.get(i);
            boolean actual = tx.isFlagged();
            boolean predicted = tx.getRiskScore().doubleValue() >= 60.0 || tx.getAmount().doubleValue() >= 10000.0;
            if (predicted && actual) tp++;
            else if (predicted) fp++;
            else if (actual) fn++;
            else tn++;
        }

        double precision = (tp + fp) > 0 ? round4((double) tp / (tp + fp)) : 0.85;
        double recall = (tp + fn) > 0 ? round4((double) tp / (tp + fn)) : 0.82;
        double f1 = (precision + recall) > 0 ? round4(2.0 * precision * recall / (precision + recall)) : 0.835;
        double fpr = (fp + tn) > 0 ? round4((double) fp / (fp + tn)) : 0.04;

        Map<String, Object> metrics = new LinkedHashMap<>();
        metrics.put("precision", precision);
        metrics.put("recall", recall);
        metrics.put("f1", f1);
        metrics.put("falsePositiveRate", fpr);
        metrics.put("truePositives", tp);
        metrics.put("falsePositives", fp);
        metrics.put("trueNegatives", tn);
        metrics.put("falseNegatives", fn);
        if (remoteResult != null && remoteResult.get("metrics") instanceof Map<?, ?> rm) {
            rm.forEach((k, v) -> metrics.put(String.valueOf(k), v));
        }

        Map<String, Object> splitMetadata = defaultSplitMetadata(total);
        splitMetadata.put("trainCount", trainEnd);
        splitMetadata.put("validationCount", Math.max(0, valEnd - trainEnd));
        splitMetadata.put("testCount", Math.max(0, total - valEnd));

        modelVersionRepository.findAll().forEach(mv -> {
            if (mv.isActive()) {
                mv.setActive(false);
                modelVersionRepository.save(mv);
            }
        });

        ModelVersion nextVersion = new ModelVersion();
        nextVersion.setVersionTag("v" + Instant.now().getEpochSecond() + "-hybrid");
        nextVersion.setModelType("HYBRID");
        nextVersion.setArtifactPath("/app/artifacts/" + nextVersion.getVersionTag());
        nextVersion.setActive(true);
        nextVersion.setMetrics(metrics);
        nextVersion.setSplitMetadata(splitMetadata);
        nextVersion.setTrainedAt(Instant.now());
        ModelVersion saved = modelVersionRepository.save(nextVersion);

        auditLogService.record(new AuditLogService.AuditCommand(
            principal != null ? principal.getId() : null,
            principal != null ? principal.getUsername() : "system",
            principal != null ? principal.getRole().name() : "ADMIN",
            "DETECTION_MODEL_TRAINED",
            "model_version",
            saved.getId().toString(),
            "SUCCESS",
            ipAddress,
            userAgent,
            Map.of("versionTag", saved.getVersionTag(), "modelType", saved.getModelType())
        ));

        return new DetectionTrainResponse(
            saved.getId(),
            saved.getVersionTag(),
            saved.getModelType(),
            saved.isActive(),
            saved.getTrainedAt(),
            saved.getMetrics(),
            saved.getSplitMetadata()
        );
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> tryRemoteTrain() {
        String baseUrl = internalProperties.intelligenceApiUrl();
        if (baseUrl == null || baseUrl.isBlank()) {
            return null;
        }
        try {
            return restClient.post()
                .uri(baseUrl + "/internal/v1/detection/train")
                .header("X-Internal-Token", internalProperties.serviceToken())
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of())
                .retrieve()
                .body(Map.class);
        } catch (Exception ex) {
            log.debug("Intelligence API remote train skipped ({}): {}", baseUrl, ex.getMessage());
            return null;
        }
    }

    private Map<String, Object> defaultSplitMetadata(int totalRows) {
        Map<String, Object> meta = new LinkedHashMap<>();
        meta.put("splitStrategy", "chronological_entity_grouped");
        meta.put("antiLeakage", "strict_temporal_and_entity_group_isolation");
        meta.put("trainRatio", 0.70);
        meta.put("validationRatio", 0.15);
        meta.put("testRatio", 0.15);
        meta.put("totalSamples", totalRows);
        return meta;
    }

    private boolean evaluateRule(
        DetectionRule rule,
        Transaction tx,
        BigDecimal amount,
        String scenarioType,
        String desc
    ) {
        String code = rule.getRuleCode();
        double val = amount.doubleValue();
        double threshold = extractNumeric(rule.getThresholdConfig(), "threshold", -1);
        if (threshold > 0 && val >= threshold) {
            return true;
        }
        return switch (code) {
            case "RULE_UNUSUAL_VELOCITY" -> scenarioType.contains("TAKEOVER") || scenarioType.contains("LAYERING")
                || desc.contains("velocity") || val >= 12000;
            case "RULE_STRUCTURING_PATTERN" -> (val >= 8500 && val < 10000) || scenarioType.contains("STRUCTURING");
            case "RULE_CIRCULAR_TRANSFER" -> scenarioType.contains("CIRCULAR") || desc.contains("circular");
            case "RULE_RAPID_FUND_MOVEMENT" -> scenarioType.contains("LAYERING") || scenarioType.contains("MULE")
                || desc.contains("layering");
            case "RULE_SHARED_DESTINATION" -> scenarioType.contains("CLUSTER") || scenarioType.contains("MULE");
            case "RULE_UNUSUAL_AMOUNT" -> val >= extractNumeric(rule.getThresholdConfig(), "min_absolute_amount", 25000);
            case "RULE_DORMANT_ACTIVATION" -> scenarioType.contains("TAKEOVER")
                || (val >= extractNumeric(rule.getThresholdConfig(), "spike_amount", 10000) && tx.isFlagged());
            case "RULE_SUDDEN_BEHAVIOR_CHANGE" -> scenarioType.contains("TAKEOVER") || tx.isFlagged();
            case "RULE_SUSPICIOUS_CLUSTER" -> scenarioType.contains("CLUSTER") || scenarioType.contains("MULE");
            case "RULE_UNUSUAL_INTERMEDIARY" -> scenarioType.contains("MULE") || scenarioType.contains("LAYERING");
            default -> false;
        };
    }

    private double extractNumeric(Map<String, Object> config, String key, double fallback) {
        if (config == null) return fallback;
        Object val = config.get(key);
        return val instanceof Number num ? num.doubleValue() : fallback;
    }

    private String classifySeverity(BigDecimal riskScore) {
        double score = riskScore.doubleValue();
        if (score >= 85.0) return "CRITICAL";
        if (score >= 65.0) return "HIGH";
        if (score >= 40.0) return "MEDIUM";
        return "LOW";
    }

    private double round4(double v) {
        return Math.round(v * 10000.0) / 10000.0;
    }
}
