package com.moneytrail.core.service;

import com.moneytrail.core.domain.Account;
import com.moneytrail.core.domain.AuditLog;
import com.moneytrail.core.domain.DetectionResult;
import com.moneytrail.core.domain.Investigation;
import com.moneytrail.core.domain.Transaction;
import com.moneytrail.core.repository.AccountRepository;
import com.moneytrail.core.repository.AuditLogRepository;
import com.moneytrail.core.repository.DetectionResultRepository;
import com.moneytrail.core.repository.InvestigationRepository;
import com.moneytrail.core.repository.TransactionRepository;
import com.moneytrail.core.security.UserPrincipal;
import com.moneytrail.core.web.dto.DetectionMetricsResponse;
import com.moneytrail.core.web.exception.ApiBadRequestException;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class ReportService {

    private static final Set<String> VALID_FORMATS = Set.of("csv", "pdf");

    private final DetectionResultRepository detectionResultRepository;
    private final AccountRepository accountRepository;
    private final InvestigationRepository investigationRepository;
    private final TransactionRepository transactionRepository;
    private final AuditLogRepository auditLogRepository;
    private final DetectionService detectionService;
    private final AuditLogService auditLogService;

    public ReportService(
        DetectionResultRepository detectionResultRepository,
        AccountRepository accountRepository,
        InvestigationRepository investigationRepository,
        TransactionRepository transactionRepository,
        AuditLogRepository auditLogRepository,
        DetectionService detectionService,
        AuditLogService auditLogService
    ) {
        this.detectionResultRepository = detectionResultRepository;
        this.accountRepository = accountRepository;
        this.investigationRepository = investigationRepository;
        this.transactionRepository = transactionRepository;
        this.auditLogRepository = auditLogRepository;
        this.detectionService = detectionService;
        this.auditLogService = auditLogService;
    }

    @Transactional
    public ExportedReport export(
        String category,
        String format,
        String fromParam,
        String toParam,
        UserPrincipal principal,
        String ipAddress,
        String userAgent
    ) {
        String normCategory = normalizeCategory(category);
        String normFormat = format == null ? "" : format.trim().toLowerCase(Locale.ROOT);
        if (!VALID_FORMATS.contains(normFormat)) {
            throw new ApiBadRequestException("Unsupported export format: " + format);
        }

        if ("audit_logs".equals(normCategory) && principal != null
            && !"ADMIN".equalsIgnoreCase(principal.getRole().name())) {
            throw new AccessDeniedException("Audit log reports require ADMIN privileges.");
        }

        Instant from = parseInstantOrNull(fromParam);
        Instant to = parseInstantOrNull(toParam);

        List<String> header;
        List<List<String>> rows = new ArrayList<>();
        String title;

        switch (normCategory) {
            case "fraud_detection" -> {
                title = "MONEY TRAIL - Fraud Detection Report";
                header = List.of("id", "accountNumber", "severity", "riskScore", "triggeredRules", "isSynthetic", "detectedAt");
                List<DetectionResult> list = detectionResultRepository
                    .findAll(PageRequest.of(0, 500, Sort.by(Sort.Direction.DESC, "detectedAt"))).getContent();
                for (DetectionResult r : list) {
                    if (!inRange(r.getDetectedAt(), from, to)) continue;
                    rows.add(List.of(
                        r.getId().toString(),
                        r.getAccount().getAccountNumber(),
                        r.getSeverity(),
                        r.getRiskScore().toPlainString(),
                        String.join(";", r.getTriggeredRules()),
                        String.valueOf(r.isSynthetic()),
                        r.getDetectedAt().toString()
                    ));
                }
            }
            case "account_risk" -> {
                title = "MONEY TRAIL - Account Risk Report";
                header = List.of("id", "accountNumber", "accountType", "riskTier", "riskScore", "status", "isSynthetic");
                List<Account> list = accountRepository
                    .findAll(PageRequest.of(0, 500, Sort.by(Sort.Direction.DESC, "riskScore"))).getContent();
                for (Account a : list) {
                    if (!inRange(a.getCreatedAt(), from, to)) continue;
                    rows.add(List.of(
                        a.getId().toString(),
                        a.getAccountNumber(),
                        a.getAccountType(),
                        a.getRiskTier(),
                        a.getRiskScore().toPlainString(),
                        a.getStatus(),
                        String.valueOf(a.isSynthetic())
                    ));
                }
            }
            case "investigations" -> {
                title = "MONEY TRAIL - Investigations Summary Report";
                header = List.of("id", "caseNumber", "title", "status", "priority", "description", "createdAt");
                List<Investigation> list = investigationRepository
                    .findAll(PageRequest.of(0, 500, Sort.by(Sort.Direction.DESC, "createdAt"))).getContent();
                for (Investigation inv : list) {
                    if (!inRange(inv.getCreatedAt(), from, to)) continue;
                    rows.add(List.of(
                        inv.getId().toString(),
                        inv.getCaseNumber(),
                        inv.getTitle(),
                        inv.getStatus(),
                        inv.getPriority(),
                        inv.getDescription() != null ? inv.getDescription() : "",
                        inv.getCreatedAt().toString()
                    ));
                }
            }
            case "transaction_trails" -> {
                title = "MONEY TRAIL - Transaction Trail Report";
                header = List.of("id", "senderAccount", "receiverAccount", "amount", "currency", "status", "riskScore", "txTimestamp");
                List<Transaction> list = transactionRepository.findAllWithAccountsOrderByTxTimestampAsc();
                for (Transaction tx : list) {
                    if (!inRange(tx.getTxTimestamp(), from, to)) continue;
                    rows.add(List.of(
                        tx.getId().toString(),
                        tx.getSenderAccount().getAccountNumber(),
                        tx.getReceiverAccount().getAccountNumber(),
                        tx.getAmount().toPlainString(),
                        tx.getCurrency(),
                        tx.getStatus(),
                        tx.getRiskScore().toPlainString(),
                        tx.getTxTimestamp().toString()
                    ));
                }
            }
            case "detection_performance" -> {
                title = "MONEY TRAIL - Detection Performance Report";
                header = List.of("versionTag", "modelType", "precision", "recall", "f1", "falsePositiveRate", "totalEvaluated");
                DetectionMetricsResponse m = detectionService.getMetrics();
                rows.add(List.of(
                    m.versionTag(),
                    m.modelType(),
                    String.valueOf(m.precision()),
                    String.valueOf(m.recall()),
                    String.valueOf(m.f1()),
                    String.valueOf(m.falsePositiveRate()),
                    String.valueOf(m.totalEvaluated())
                ));
            }
            case "audit_logs" -> {
                title = "MONEY TRAIL - Audit Log Report";
                header = List.of("id", "actorUsername", "actorRole", "action", "resourceType", "resourceId", "outcome", "createdAt");
                List<AuditLog> list = auditLogRepository
                    .findAll(PageRequest.of(0, 500, Sort.by(Sort.Direction.DESC, "createdAt"))).getContent();
                for (AuditLog al : list) {
                    if (!inRange(al.getCreatedAt(), from, to)) continue;
                    rows.add(List.of(
                        String.valueOf(al.getId()),
                        al.getActorUsername() != null ? al.getActorUsername() : "",
                        al.getActorRole() != null ? al.getActorRole() : "",
                        al.getAction(),
                        al.getResourceType(),
                        al.getResourceId() != null ? al.getResourceId() : "",
                        al.getOutcome(),
                        al.getCreatedAt().toString()
                    ));
                }
            }
            default -> throw new ApiBadRequestException("Unsupported report category: " + category);
        }

        auditLogService.record(new AuditLogService.AuditCommand(
            principal != null ? principal.getId() : null,
            principal != null ? principal.getUsername() : "system",
            principal != null ? principal.getRole().name() : "ANALYST",
            "REPORT_EXPORTED",
            "report",
            normCategory,
            "SUCCESS",
            ipAddress,
            userAgent,
            Map.of("category", normCategory, "format", normFormat, "rowCount", rows.size())
        ));

        if ("pdf".equals(normFormat)) {
            List<String> pdfLines = new ArrayList<>();
            pdfLines.add("Generated: " + Instant.now() + " | Synthetic/research data only");
            pdfLines.add(String.join(" | ", header));
            for (List<String> r : rows) {
                pdfLines.add(String.join(" | ", r));
            }
            if (rows.isEmpty()) {
                pdfLines.add("No records matched the selected range.");
            }
            byte[] pdf = SimplePdfWriter.renderReport(title, pdfLines);
            return new ExportedReport(
                pdf,
                "application/pdf",
                normCategory + ".pdf"
            );
        }

        StringBuilder csv = new StringBuilder();
        csv.append(CsvSupport.writeRow(header)).append('\n');
        for (List<String> row : rows) {
            csv.append(CsvSupport.writeRow(row)).append('\n');
        }
        return new ExportedReport(
            csv.toString().getBytes(StandardCharsets.UTF_8),
            "text/csv; charset=utf-8",
            normCategory + ".csv"
        );
    }

    private String normalizeCategory(String category) {
        if (category == null || category.isBlank()) {
            throw new ApiBadRequestException("Report category is required.");
        }
        String norm = category.trim().toLowerCase(Locale.ROOT);
        return switch (norm) {
            case "fraud_detection" -> "fraud_detection";
            case "account_risk" -> "account_risk";
            case "investigations" -> "investigations";
            case "transaction_trail", "transaction_trails" -> "transaction_trails";
            case "detection_performance" -> "detection_performance";
            case "audit_log", "audit_logs" -> "audit_logs";
            default -> throw new ApiBadRequestException("Unsupported report category: " + category);
        };
    }

    private Instant parseInstantOrNull(String value) {
        if (value == null || value.isBlank()) return null;
        try {
            return Instant.parse(value.trim());
        } catch (DateTimeParseException ex) {
            throw new ApiBadRequestException("Invalid ISO-8601 timestamp: " + value);
        }
    }

    private boolean inRange(Instant ts, Instant from, Instant to) {
        if (ts == null) return true;
        if (from != null && ts.isBefore(from)) return false;
        if (to != null && ts.isAfter(to)) return false;
        return true;
    }

    public record ExportedReport(
        byte[] content,
        String contentType,
        String filename
    ) {}
}
