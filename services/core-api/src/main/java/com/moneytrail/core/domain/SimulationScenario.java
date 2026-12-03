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
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

@Entity
@Table(name = "simulation_scenarios")
public class SimulationScenario {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @Column(name = "name", nullable = false, length = 150)
    private String name;

    @Column(name = "scenario_type", nullable = false, length = 48)
    private String scenarioType;

    @Column(name = "status", nullable = false, length = 24)
    private String status = "IDLE";

    @Column(name = "seed", nullable = false)
    private long seed = 42L;

    @Column(name = "target_account_count", nullable = false)
    private int targetAccountCount = 50;

    @Column(name = "target_transaction_count", nullable = false)
    private int targetTransactionCount = 500;

    @Column(name = "generated_count", nullable = false)
    private int generatedCount = 0;

    @Column(name = "suspicious_ratio", nullable = false, precision = 5, scale = 4)
    private BigDecimal suspiciousRatio = new BigDecimal("0.1500");

    @Column(name = "tx_per_second", nullable = false, precision = 8, scale = 2)
    private BigDecimal txPerSecond = new BigDecimal("10.00");

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "config", nullable = false, columnDefinition = "jsonb")
    private Map<String, Object> config = new HashMap<>();

    @Column(name = "is_synthetic", nullable = false)
    private boolean isSynthetic = true;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "created_by")
    private User createdBy;

    @Column(name = "started_at")
    private Instant startedAt;

    @Column(name = "completed_at")
    private Instant completedAt;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    @PrePersist
    void onCreate() {
        Instant now = Instant.now();
        if (this.createdAt == null) {
            this.createdAt = now;
        }
        if (this.updatedAt == null) {
            this.updatedAt = now;
        }
        if (this.config == null) {
            this.config = new HashMap<>();
        }
    }

    @PreUpdate
    void onUpdate() {
        this.updatedAt = Instant.now();
    }

    public UUID getId() {
        return id;
    }

    public void setId(UUID id) {
        this.id = id;
    }

    public String getName() {
        return name;
    }

    public void setName(String name) {
        this.name = name;
    }

    public String getScenarioType() {
        return scenarioType;
    }

    public void setScenarioType(String scenarioType) {
        this.scenarioType = scenarioType;
    }

    public String getStatus() {
        return status;
    }

    public void setStatus(String status) {
        this.status = status;
    }

    public long getSeed() {
        return seed;
    }

    public void setSeed(long seed) {
        this.seed = seed;
    }

    public int getTargetAccountCount() {
        return targetAccountCount;
    }

    public void setTargetAccountCount(int targetAccountCount) {
        this.targetAccountCount = targetAccountCount;
    }

    public int getTargetTransactionCount() {
        return targetTransactionCount;
    }

    public void setTargetTransactionCount(int targetTransactionCount) {
        this.targetTransactionCount = targetTransactionCount;
    }

    public int getGeneratedCount() {
        return generatedCount;
    }

    public void setGeneratedCount(int generatedCount) {
        this.generatedCount = generatedCount;
    }

    public BigDecimal getSuspiciousRatio() {
        return suspiciousRatio;
    }

    public void setSuspiciousRatio(BigDecimal suspiciousRatio) {
        this.suspiciousRatio = suspiciousRatio;
    }

    public BigDecimal getTxPerSecond() {
        return txPerSecond;
    }

    public void setTxPerSecond(BigDecimal txPerSecond) {
        this.txPerSecond = txPerSecond;
    }

    public Map<String, Object> getConfig() {
        return config;
    }

    public void setConfig(Map<String, Object> config) {
        this.config = config;
    }

    public boolean isSynthetic() {
        return isSynthetic;
    }

    public void setSynthetic(boolean synthetic) {
        isSynthetic = synthetic;
    }

    public User getCreatedBy() {
        return createdBy;
    }

    public void setCreatedBy(User createdBy) {
        this.createdBy = createdBy;
    }

    public Instant getStartedAt() {
        return startedAt;
    }

    public void setStartedAt(Instant startedAt) {
        this.startedAt = startedAt;
    }

    public Instant getCompletedAt() {
        return completedAt;
    }

    public void setCompletedAt(Instant completedAt) {
        this.completedAt = completedAt;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public void setCreatedAt(Instant createdAt) {
        this.createdAt = createdAt;
    }

    public Instant getUpdatedAt() {
        return updatedAt;
    }

    public void setUpdatedAt(Instant updatedAt) {
        this.updatedAt = updatedAt;
    }
}
