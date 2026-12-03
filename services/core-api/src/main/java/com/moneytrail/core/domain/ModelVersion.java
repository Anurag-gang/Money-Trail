package com.moneytrail.core.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.PrePersist;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

@Entity
@Table(name = "model_versions")
public class ModelVersion {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @Column(name = "version_tag", nullable = false, unique = true, length = 64)
    private String versionTag;

    @Column(name = "model_type", nullable = false, length = 48)
    private String modelType;

    @Column(name = "artifact_path", length = 512)
    private String artifactPath;

    @Column(name = "is_active", nullable = false)
    private boolean isActive = false;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "metrics", nullable = false, columnDefinition = "jsonb")
    private Map<String, Object> metrics = new HashMap<>();

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "split_metadata", nullable = false, columnDefinition = "jsonb")
    private Map<String, Object> splitMetadata = new HashMap<>();

    @Column(name = "trained_at", nullable = false)
    private Instant trainedAt;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @PrePersist
    void onCreate() {
        Instant now = Instant.now();
        if (this.trainedAt == null) {
            this.trainedAt = now;
        }
        if (this.createdAt == null) {
            this.createdAt = now;
        }
        if (this.metrics == null) {
            this.metrics = new HashMap<>();
        }
        if (this.splitMetadata == null) {
            this.splitMetadata = new HashMap<>();
        }
    }

    public UUID getId() {
        return id;
    }

    public void setId(UUID id) {
        this.id = id;
    }

    public String getVersionTag() {
        return versionTag;
    }

    public void setVersionTag(String versionTag) {
        this.versionTag = versionTag;
    }

    public String getModelType() {
        return modelType;
    }

    public void setModelType(String modelType) {
        this.modelType = modelType;
    }

    public String getArtifactPath() {
        return artifactPath;
    }

    public void setArtifactPath(String artifactPath) {
        this.artifactPath = artifactPath;
    }

    public boolean isActive() {
        return isActive;
    }

    public void setActive(boolean active) {
        isActive = active;
    }

    public Map<String, Object> getMetrics() {
        return metrics;
    }

    public void setMetrics(Map<String, Object> metrics) {
        this.metrics = metrics;
    }

    public Map<String, Object> getSplitMetadata() {
        return splitMetadata;
    }

    public void setSplitMetadata(Map<String, Object> splitMetadata) {
        this.splitMetadata = splitMetadata;
    }

    public Instant getTrainedAt() {
        return trainedAt;
    }

    public void setTrainedAt(Instant trainedAt) {
        this.trainedAt = trainedAt;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public void setCreatedAt(Instant createdAt) {
        this.createdAt = createdAt;
    }
}
