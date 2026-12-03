package com.moneytrail.core.service;

import com.moneytrail.core.domain.Account;
import com.moneytrail.core.domain.Transaction;
import com.moneytrail.core.repository.AccountRepository;
import com.moneytrail.core.repository.DetectionRuleRepository;
import com.moneytrail.core.repository.FraudAlertRepository;
import com.moneytrail.core.repository.InvestigationRepository;
import com.moneytrail.core.repository.TransactionRepository;
import com.moneytrail.core.web.dto.DemoMetricsResponse;
import com.moneytrail.core.web.dto.DemoTraceResponse;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class PublicDemoService {

    public static final String SYNTHETIC_DISCLAIMER =
        "Synthetic demonstration data — model risk indicators do not establish actual criminal conduct.";

    private final AccountRepository accountRepository;
    private final TransactionRepository transactionRepository;
    private final FraudAlertRepository fraudAlertRepository;
    private final InvestigationRepository investigationRepository;
    private final DetectionRuleRepository detectionRuleRepository;

    public PublicDemoService(
        AccountRepository accountRepository,
        TransactionRepository transactionRepository,
        FraudAlertRepository fraudAlertRepository,
        InvestigationRepository investigationRepository,
        DetectionRuleRepository detectionRuleRepository
    ) {
        this.accountRepository = accountRepository;
        this.transactionRepository = transactionRepository;
        this.fraudAlertRepository = fraudAlertRepository;
        this.investigationRepository = investigationRepository;
        this.detectionRuleRepository = detectionRuleRepository;
    }

    @Transactional(readOnly = true)
    public DemoMetricsResponse getDemoMetrics() {
        long totalAccounts = accountRepository.countByIsSyntheticTrue();
        long highRiskAccounts = accountRepository.countByIsSyntheticTrueAndRiskTierIn(List.of("HIGH", "CRITICAL"));
        long totalTransactions = transactionRepository.countByIsSyntheticTrue();
        long flaggedTransactions = transactionRepository.countByIsSyntheticTrueAndIsFlaggedTrue();
        BigDecimal totalVolume = scale2(transactionRepository.sumSyntheticVolume());
        BigDecimal averageRiskScore = scale2(transactionRepository.avgSyntheticRiskScore());
        long openAlerts = fraudAlertRepository.countByIsSyntheticTrueAndStatusIn(
            List.of("OPEN", "ACKNOWLEDGED", "IN_INVESTIGATION")
        );
        long activeInvestigations = investigationRepository.countByIsSyntheticTrueAndStatusNot("CLOSED");
        long enabledDetectionRules = detectionRuleRepository.countByIsEnabledTrue();

        Map<String, Long> riskDistribution = new LinkedHashMap<>();
        riskDistribution.put("LOW", 0L);
        riskDistribution.put("MEDIUM", 0L);
        riskDistribution.put("HIGH", 0L);
        riskDistribution.put("CRITICAL", 0L);
        for (Object[] row : accountRepository.countSyntheticByRiskTier()) {
            if (row != null && row.length >= 2 && row[0] != null && row[1] instanceof Number count) {
                riskDistribution.put(row[0].toString(), count.longValue());
            }
        }

        return new DemoMetricsResponse(
            true,
            SYNTHETIC_DISCLAIMER,
            totalAccounts,
            highRiskAccounts,
            totalTransactions,
            flaggedTransactions,
            totalVolume,
            averageRiskScore,
            openAlerts,
            activeInvestigations,
            enabledDetectionRules,
            riskDistribution
        );
    }

    @Transactional(readOnly = true)
    public DemoTraceResponse getDemoTrace() {
        List<Account> accounts = accountRepository.findByIsSyntheticTrueOrderByAccountNumberAsc();
        List<Transaction> transactions = transactionRepository.findSyntheticWithAccountsOrderByTxTimestampAsc();

        if (accounts.isEmpty() || transactions.isEmpty()) {
            return new DemoTraceResponse(
                true,
                SYNTHETIC_DISCLAIMER,
                null,
                BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP),
                BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP),
                BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP),
                0,
                false,
                List.of(),
                List.of()
            );
        }

        Map<UUID, Account> accountMap = new LinkedHashMap<>();
        for (Account acc : accounts) {
            accountMap.put(acc.getId(), acc);
        }

        Map<UUID, List<Transaction>> outgoing = new HashMap<>();
        Map<UUID, Integer> inDegree = new HashMap<>();
        Map<UUID, Integer> outDegree = new HashMap<>();

        for (Transaction tx : transactions) {
            UUID senderId = tx.getSenderAccount().getId();
            UUID receiverId = tx.getReceiverAccount().getId();
            outgoing.computeIfAbsent(senderId, ignored -> new ArrayList<>()).add(tx);
            outDegree.merge(senderId, 1, Integer::sum);
            inDegree.merge(receiverId, 1, Integer::sum);
        }

        Account sourceAccount = accounts.stream()
            .filter(a -> outDegree.getOrDefault(a.getId(), 0) > 0 && inDegree.getOrDefault(a.getId(), 0) == 0)
            .findFirst()
            .orElse(accounts.get(0));

        // BFS for reachable hop count & subgraph edges from sourceAccount
        Map<UUID, Integer> hopDistance = new HashMap<>();
        Deque<UUID> queue = new ArrayDeque<>();
        hopDistance.put(sourceAccount.getId(), 0);
        queue.add(sourceAccount.getId());

        int maxHops = 0;
        while (!queue.isEmpty()) {
            UUID current = queue.poll();
            int depth = hopDistance.get(current);
            for (Transaction tx : outgoing.getOrDefault(current, List.of())) {
                UUID next = tx.getReceiverAccount().getId();
                if (!hopDistance.containsKey(next)) {
                    int nextDepth = depth + 1;
                    hopDistance.put(next, nextDepth);
                    maxHops = Math.max(maxHops, nextDepth);
                    queue.add(next);
                }
            }
        }

        boolean hasCircularPattern = detectCycle(outgoing, accountMap.keySet());

        // Unique transaction sum: sum each distinct transaction in the synthetic graph once
        BigDecimal uniqueTransactionSum = transactions.stream()
            .map(Transaction::getAmount)
            .reduce(BigDecimal.ZERO, BigDecimal::add);

        // Gross volume: sum of edge amounts along simple + 1-cycle-bounded paths from sourceAccount
        BigDecimal grossVolume = computePathGrossVolume(sourceAccount.getId(), outgoing);
        if (grossVolume.compareTo(uniqueTransactionSum) < 0) {
            grossVolume = uniqueTransactionSum;
        }

        // Estimated fund flow: net non-circular outflow originating from sourceAccount, capped by unique outflow
        BigDecimal sourceOutflow = outgoing.getOrDefault(sourceAccount.getId(), List.of()).stream()
            .map(Transaction::getAmount)
            .reduce(BigDecimal.ZERO, BigDecimal::add);

        BigDecimal terminalInflow = transactions.stream()
            .filter(tx -> outDegree.getOrDefault(tx.getReceiverAccount().getId(), 0) == 0)
            .map(Transaction::getAmount)
            .reduce(BigDecimal.ZERO, BigDecimal::add);

        BigDecimal estimatedFundFlow = sourceOutflow.compareTo(BigDecimal.ZERO) > 0 && terminalInflow.compareTo(BigDecimal.ZERO) > 0
            ? sourceOutflow.min(terminalInflow)
            : sourceOutflow;

        List<DemoTraceResponse.TraceNode> nodes = accounts.stream()
            .map(acc -> {
                int in = inDegree.getOrDefault(acc.getId(), 0);
                int out = outDegree.getOrDefault(acc.getId(), 0);
                String roleInTrace;
                if (acc.getId().equals(sourceAccount.getId())) {
                    roleInTrace = "ORIGINATOR";
                } else if ((in >= 2 && out == 0) || (in >= 3 && out <= 1)) {
                    roleInTrace = "COLLECTOR";
                } else if (in > 0 && out > 0) {
                    roleInTrace = "INTERMEDIARY";
                } else {
                    roleInTrace = "BENEFICIARY";
                }
                return new DemoTraceResponse.TraceNode(
                    acc.getId(),
                    acc.getAccountNumber(),
                    acc.getAccountType(),
                    scale2(acc.getRiskScore()),
                    acc.getRiskTier(),
                    roleInTrace
                );
            })
            .toList();

        List<DemoTraceResponse.TraceEdge> edges = transactions.stream()
            .map(tx -> new DemoTraceResponse.TraceEdge(
                tx.getId(),
                tx.getSenderAccount().getId(),
                tx.getReceiverAccount().getId(),
                tx.getSenderAccount().getAccountNumber(),
                tx.getReceiverAccount().getAccountNumber(),
                scale2(tx.getAmount()),
                tx.getCurrency(),
                tx.getTxTimestamp(),
                scale2(tx.getRiskScore()),
                tx.isFlagged()
            ))
            .toList();

        return new DemoTraceResponse(
            true,
            SYNTHETIC_DISCLAIMER,
            sourceAccount.getAccountNumber(),
            scale2(grossVolume),
            scale2(uniqueTransactionSum),
            scale2(estimatedFundFlow),
            maxHops,
            hasCircularPattern,
            nodes,
            edges
        );
    }

    private BigDecimal computePathGrossVolume(UUID sourceId, Map<UUID, List<Transaction>> outgoing) {
        BigDecimal[] total = new BigDecimal[] {BigDecimal.ZERO};
        Set<UUID> visitedEdges = new HashSet<>();
        Set<UUID> onPathNodes = new HashSet<>();
        onPathNodes.add(sourceId);
        dfsPathVolume(sourceId, outgoing, visitedEdges, onPathNodes, total, 0);
        return total[0];
    }

    private void dfsPathVolume(
        UUID current,
        Map<UUID, List<Transaction>> outgoing,
        Set<UUID> visitedEdges,
        Set<UUID> onPathNodes,
        BigDecimal[] total,
        int depth
    ) {
        if (depth >= 8) {
            return;
        }
        for (Transaction tx : outgoing.getOrDefault(current, List.of())) {
            total[0] = total[0].add(tx.getAmount());
            UUID next = tx.getReceiverAccount().getId();
            if (!onPathNodes.contains(next) && visitedEdges.add(tx.getId())) {
                onPathNodes.add(next);
                dfsPathVolume(next, outgoing, visitedEdges, onPathNodes, total, depth + 1);
                onPathNodes.remove(next);
            }
        }
    }

    private boolean detectCycle(Map<UUID, List<Transaction>> outgoing, Set<UUID> nodes) {
        Set<UUID> visiting = new HashSet<>();
        Set<UUID> visited = new HashSet<>();
        for (UUID node : nodes) {
            if (!visited.contains(node) && hasCycleDfs(node, outgoing, visiting, visited)) {
                return true;
            }
        }
        return false;
    }

    private boolean hasCycleDfs(
        UUID node,
        Map<UUID, List<Transaction>> outgoing,
        Set<UUID> visiting,
        Set<UUID> visited
    ) {
        visiting.add(node);
        for (Transaction tx : outgoing.getOrDefault(node, List.of())) {
            UUID next = tx.getReceiverAccount().getId();
            if (visiting.contains(next)) {
                return true;
            }
            if (!visited.contains(next) && hasCycleDfs(next, outgoing, visiting, visited)) {
                return true;
            }
        }
        visiting.remove(node);
        visited.add(node);
        return false;
    }

    private BigDecimal scale2(BigDecimal value) {
        if (value == null) {
            return BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
        }
        return value.setScale(2, RoundingMode.HALF_UP);
    }
}
