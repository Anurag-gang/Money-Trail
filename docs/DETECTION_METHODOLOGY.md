# MONEY TRAIL — Detection Methodology

MONEY TRAIL uses a **4-signal hybrid scoring pipeline** combining deterministic rules, unsupervised anomaly detection, supervised gradient boosting, and graph topology.

```mermaid
flowchart LR
  Tx[Incoming Transaction] --> Rules["10 Behavioral Rules (40%)"]
  Tx --> Iso["Isolation Forest Anomaly (25%)"]
  Tx --> XGB["XGBoost Classifier (20%)"]
  Tx --> Graph["Graph Centrality & Motifs (15%)"]
  Rules --> Combine["Weighted Risk Score (0-100)"]
  Iso --> Combine
  XGB --> Combine
  Graph --> Combine
  Combine --> Alert["Explainable DetectionResult + FraudAlert"]
```

## 10 Behavioral Rule Patterns
1. `RULE_UNUSUAL_VELOCITY` (`unusual_velocity`)
2. `RULE_STRUCTURING_PATTERN` (`structuring_like_patterns`)
3. `RULE_CIRCULAR_TRANSFER` (`circular_transfers`)
4. `RULE_RAPID_FUND_MOVEMENT` (`rapid_fund_movement`)
5. `RULE_SHARED_DESTINATION` (`shared_destinations`)
6. `RULE_UNUSUAL_AMOUNT` (`unusual_amounts`)
7. `RULE_DORMANT_ACTIVATION` (`dormant_activation`)
8. `RULE_SUDDEN_BEHAVIOR_CHANGE` (`sudden_behavior_change`)
9. `RULE_SUSPICIOUS_CLUSTER` (`suspicious_clusters`)
10. `RULE_UNUSUAL_INTERMEDIARY` (`unusual_intermediary_activity`)

## Anti-Leakage Training Discipline
- **Chronological & Entity-Grouped Splits:** Training (70%), Validation (15%), and Test (15%) sets are partitioned strictly by timestamp and entity groups so future or shared-entity signals never leak into training folds.
- **Model Versioning:** Every training run persists an immutable `model_versions` record with `metrics` (Precision, Recall, F1, FPR, Confusion Matrix) and `split_metadata`.
