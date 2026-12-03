package com.moneytrail.core.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.PrePersist;
import jakarta.persistence.Table;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

@Entity
@Table(name = "detection_results")
public class DetectionResult {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "transaction_id")
    private Transaction transaction;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "account_id", nullable = false)
    private Account account;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "model_version_id")
    private ModelVersion modelVersion;

    @Column(name = "risk_score", nullable = false, precision = 5, scale = 2)
    private BigDecimal riskScore;

    @Column(name = "severity", nullable = false, length = 16)
    private String severity;

    @Column(name = "rule_score", nullable = false, precision = 5, scale = 2)
    private BigDecimal ruleScore = BigDecimal.ZERO;

    @Column(name = "anomaly_score", nullable = false, precision = 5, scale = 2)
    private BigDecimal anomalyScore = BigDecimal.ZERO;

    @Column(name = "ml_probability", nullable = false, precision = 6, scale = 5)
    private BigDecimal mlProbability = BigDecimal.ZERO;

    @Column(name = "graph_score", nullable = false, precision = 5, scale = 2)
    private BigDecimal graphScore = BigDecimal.ZERO;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "triggered_rules", nullable = false, columnDefinition = "jsonb")
    private List<String> triggeredRules = new ArrayList<>();

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "supporting_evidence", nullable = false, columnDefinition = "jsonb")
    private Map<String, Object> supportingEvidence = new HashMap<>();

    @Column(name = "latency_ms", nullable = false)
    private int latencyMs = 0;

    @Column(name = "is_synthetic", nullable = false)
    private boolean isSynthetic = false;

    @Column(name = "detected_at", nullable = false)
    private Instant detectedAt;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @PrePersist
    void onCreate() {
        Instant now = Instant.now();
        if (this.detectedAt == null) {
            this.detectedAt = now;
        }
        if (this.createdAt == null) {
            this.createdAt = now;
        }
        if (this.triggeredRules == null) {
            this.triggeredRules = new ArrayList<>();
        }
        if (this.supportingEvidence == null) {
            this.supportingEvidence = new HashMap<>();
        }
    }

    public UUID getId() {
        return id;
    }

    public void setId(UUID id) {
        this.id = id;
    }

    public Transaction getTransaction() {
        return transaction;
    }

    public void setTransaction(Transaction transaction) {
        this.transaction = transaction;
    }

    public Account getAccount() {
        return account;
    }

    public void setAccount(Account account) {
        this.account = account;
    }

    public ModelVersion getModelVersion() {
        return modelVersion;
    }

    public void setModelVersion(ModelVersion modelVersion) {
        this.modelVersion = modelVersion;
    }

    public BigDecimal getRiskScore() {
        return riskScore;
    }

    public void setRiskScore(BigDecimal riskScore) {
        this.riskScore = riskScore;
    }

    public String getSeverity() {
        return severity;
    }

    public void setSeverity(String severity) {
        this.severity = severity;
    }

    public BigDecimal getRuleScore() {
        return ruleScore;
    }

    public void setRuleScore(BigDecimal ruleScore) {
        this.ruleScore = ruleScore;
    }

    public BigDecimal getAnomalyScore() {
        return anomalyScore;
    }

    public void setAnomalyScore(BigDecimal anomalyScore) {
        this.anomalyScore = anomalyScore;
    }

    public BigDecimal getMlProbability() {
        return mlProbability;
    }

    public void setMlProbability(BigDecimal mlProbability) {
        this.mlProbability = mlProbability;
    }

    public BigDecimal getGraphScore() {
        return graphScore;
    }

    public void setGraphScore(BigDecimal graphScore) {
        this.graphScore = graphScore;
    }

    public List<String> getTriggeredRules() {
        return triggeredRules;
    }

    public void setTriggeredRules(List<String> triggeredRules) {
        this.triggeredRules = triggeredRules;
    }

    public Map<String, Object> getSupportingEvidence() {
        return supportingEvidence;
    }

    public void setSupportingEvidence(Map<String, Object> supportingEvidence) {
        this.supportingEvidence = supportingEvidence;
    }

    public int getLatencyMs() {
        return latencyMs;
    }

    public void setLatencyMs(int latencyMs) {
        this.latencyMs = latencyMs;
    }

    public boolean isSynthetic() {
        return isSynthetic;
    }

    public void setSynthetic(boolean synthetic) {
        isSynthetic = synthetic;
    }

    public Instant getDetectedAt() {
        return detectedAt;
    }

    public void setDetectedAt(Instant detectedAt) {
        this.detectedAt = detectedAt;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public void setCreatedAt(Instant createdAt) {
        this.createdAt = createdAt;
    }
}
