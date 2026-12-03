package com.moneytrail.core.service;

import com.moneytrail.core.domain.Account;
import com.moneytrail.core.domain.Transaction;
import com.moneytrail.core.repository.TransactionRepository;
import com.moneytrail.core.web.dto.TraceRequest;
import com.moneytrail.core.web.dto.TraceResponse;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Follow-the-Money traversal engine.
 *
 * <p>Walks the transaction graph outward from a source account up to a configurable hop depth,
 * respecting a minimum amount filter, then derives gross volume, unique transaction sum, estimated
 * fund flow, circular transfers, intermediary accounts, repeated transfers and source-to-target
 * chains.</p>
 */
@Service
public class TraceService {

    private static final int DEFAULT_MAX_DEPTH = 3;
    private static final int MAX_MAX_DEPTH = 10;
    private static final int MAX_CYCLES = 25;
    private static final int MAX_PATHS = 50;

    private final TransactionRepository transactionRepository;

    public TraceService(TransactionRepository transactionRepository) {
        this.transactionRepository = transactionRepository;
    }

    @Transactional(readOnly = true)
    public TraceResponse trace(TraceRequest request) {
        String source = trimToNull(request.sourceAccount());
        String target = trimToNull(request.targetAccount());
        int maxDepth = clampDepth(request.maxDepth());
        BigDecimal minAmount = request.minAmount() == null
            ? BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP)
            : request.minAmount();

        if (source == null) {
            return TraceResponse.empty(null, target, maxDepth, minAmount);
        }

        List<Transaction> eligible = transactionRepository.findAllWithAccountsOrderByTxTimestampAsc()
            .stream()
            .filter(tx -> tx.getAmount() != null && tx.getAmount().compareTo(minAmount) >= 0)
            .toList();

        Map<String, Account> accounts = new LinkedHashMap<>();
        Map<String, List<Transaction>> outgoing = new HashMap<>();
        for (Transaction tx : eligible) {
            String sender = tx.getSenderAccount().getAccountNumber();
            String receiver = tx.getReceiverAccount().getAccountNumber();
            accounts.putIfAbsent(sender, tx.getSenderAccount());
            accounts.putIfAbsent(receiver, tx.getReceiverAccount());
            outgoing.computeIfAbsent(sender, ignored -> new ArrayList<>()).add(tx);
        }

        if (!accounts.containsKey(source)) {
            return TraceResponse.empty(source, target, maxDepth, minAmount);
        }

        Map<String, Integer> distance = new HashMap<>();
        Set<String> reachable = new LinkedHashSet<>();
        Set<UUID> reachableEdgeIds = new LinkedHashSet<>();
        Deque<String> queue = new ArrayDeque<>();
        reachable.add(source);
        distance.put(source, 0);
        queue.add(source);

        int hopCount = 0;
        while (!queue.isEmpty()) {
            String current = queue.poll();
            int depth = distance.getOrDefault(current, 0);
            if (depth >= maxDepth) {
                continue;
            }
            for (Transaction tx : outgoing.getOrDefault(current, List.of())) {
                String next = tx.getReceiverAccount().getAccountNumber();
                reachableEdgeIds.add(tx.getId());
                if (!reachable.contains(next)) {
                    reachable.add(next);
                    distance.put(next, depth + 1);
                    hopCount = Math.max(hopCount, depth + 1);
                    queue.add(next);
                }
            }
        }

        List<Transaction> reachableTxs = eligible.stream()
            .filter(tx -> reachableEdgeIds.contains(tx.getId()))
            .toList();

        Map<String, Integer> reachIn = new HashMap<>();
        Map<String, Integer> reachOut = new HashMap<>();
        for (Transaction tx : reachableTxs) {
            reachOut.merge(tx.getSenderAccount().getAccountNumber(), 1, Integer::sum);
            reachIn.merge(tx.getReceiverAccount().getAccountNumber(), 1, Integer::sum);
        }

        BigDecimal uniqueSum = scale2(reachableTxs.stream()
            .map(Transaction::getAmount)
            .reduce(BigDecimal.ZERO, BigDecimal::add));

        BigDecimal sourceOutflow = scale2(reachableTxs.stream()
            .filter(tx -> source.equals(tx.getSenderAccount().getAccountNumber()))
            .map(Transaction::getAmount)
            .reduce(BigDecimal.ZERO, BigDecimal::add));

        BigDecimal terminalInflow = scale2(reachableTxs.stream()
            .filter(tx -> reachOut.getOrDefault(tx.getReceiverAccount().getAccountNumber(), 0) == 0)
            .map(Transaction::getAmount)
            .reduce(BigDecimal.ZERO, BigDecimal::add));

        BigDecimal estimatedFundFlow = sourceOutflow;
        if (sourceOutflow.signum() > 0 && terminalInflow.signum() > 0) {
            estimatedFundFlow = sourceOutflow.min(terminalInflow);
        }
        estimatedFundFlow = scale2(estimatedFundFlow.min(uniqueSum));

        List<List<String>> cycles = new ArrayList<>();
        List<String> path = new ArrayList<>();
        Set<String> onPath = new LinkedHashSet<>();
        collectCycles(source, outgoing, reachable, maxDepth, 0, path, onPath, cycles);

        List<TraceResponse.TraceAccount> intermediaries = new ArrayList<>();
        for (String accountNumber : reachable) {
            if (accountNumber.equals(source)) {
                continue;
            }
            int in = reachIn.getOrDefault(accountNumber, 0);
            int out = reachOut.getOrDefault(accountNumber, 0);
            if (in > 0 && out > 0) {
                intermediaries.add(toAccount(
                    accounts.get(accountNumber), in, out, "INTERMEDIARY"));
            }
        }

        List<TraceResponse.RepeatedTransfer> repeatedTransfers = buildRepeatedTransfers(reachableTxs);

        List<TraceResponse.TracePath> paths = target != null
            ? collectTargetPaths(source, target, outgoing, reachable, maxDepth)
            : collectTerminalPaths(source, outgoing, reachable, reachOut, maxDepth);

        List<TraceResponse.TraceAccount> nodes = reachable.stream()
            .map(accountNumber -> {
                int in = reachIn.getOrDefault(accountNumber, 0);
                int out = reachOut.getOrDefault(accountNumber, 0);
                return toAccount(accounts.get(accountNumber), in, out, roleOf(source, in, out));
            })
            .toList();

        List<TraceResponse.TraceEdge> edges = reachableTxs.stream()
            .map(this::toEdge)
            .toList();

        return new TraceResponse(
            source,
            target,
            maxDepth,
            minAmount,
            hopCount,
            reachableTxs.size(),
            uniqueSum,
            uniqueSum,
            estimatedFundFlow,
            cycles,
            intermediaries,
            repeatedTransfers,
            paths,
            nodes,
            edges
        );
    }

    private void collectCycles(
        String current,
        Map<String, List<Transaction>> outgoing,
        Set<String> reachable,
        int maxDepth,
        int depth,
        List<String> path,
        Set<String> onPath,
        List<List<String>> cycles
    ) {
        if (cycles.size() >= MAX_CYCLES || depth > maxDepth) {
            return;
        }
        path.add(current);
        onPath.add(current);
        for (Transaction tx : outgoing.getOrDefault(current, List.of())) {
            String next = tx.getReceiverAccount().getAccountNumber();
            if (!reachable.contains(next)) {
                continue;
            }
            if (onPath.contains(next)) {
                int index = path.indexOf(next);
                List<String> cycle = new ArrayList<>(path.subList(index, path.size()));
                cycle.add(next);
                cycles.add(cycle);
            } else if (depth + 1 <= maxDepth) {
                collectCycles(next, outgoing, reachable, maxDepth, depth + 1, path, onPath, cycles);
            }
        }
        path.remove(path.size() - 1);
        onPath.remove(current);
    }

    private List<TraceResponse.RepeatedTransfer> buildRepeatedTransfers(List<Transaction> transactions) {
        Map<String, List<Transaction>> grouped = new LinkedHashMap<>();
        for (Transaction tx : transactions) {
            String key = tx.getSenderAccount().getAccountNumber() + "->" + tx.getReceiverAccount().getAccountNumber();
            grouped.computeIfAbsent(key, ignored -> new ArrayList<>()).add(tx);
        }
        List<TraceResponse.RepeatedTransfer> repeated = new ArrayList<>();
        for (List<Transaction> group : grouped.values()) {
            if (group.size() > 1) {
                Transaction first = group.get(0);
                BigDecimal total = scale2(group.stream()
                    .map(Transaction::getAmount)
                    .reduce(BigDecimal.ZERO, BigDecimal::add));
                repeated.add(new TraceResponse.RepeatedTransfer(
                    first.getSenderAccount().getAccountNumber(),
                    first.getReceiverAccount().getAccountNumber(),
                    group.size(),
                    total
                ));
            }
        }
        return repeated;
    }

    private List<TraceResponse.TracePath> collectTargetPaths(
        String source,
        String target,
        Map<String, List<Transaction>> outgoing,
        Set<String> reachable,
        int maxDepth
    ) {
        List<TraceResponse.TracePath> paths = new ArrayList<>();
        List<String> current = new ArrayList<>();
        current.add(source);
        Set<String> visited = new LinkedHashSet<>();
        visited.add(source);
        dfsTarget(source, target, outgoing, reachable, maxDepth, 0, current, visited, paths);
        return paths;
    }

    private void dfsTarget(
        String current,
        String target,
        Map<String, List<Transaction>> outgoing,
        Set<String> reachable,
        int maxDepth,
        int depth,
        List<String> path,
        Set<String> visited,
        List<TraceResponse.TracePath> paths
    ) {
        if (paths.size() >= MAX_PATHS || depth > maxDepth) {
            return;
        }
        if (current.equals(target) && path.size() > 1) {
            paths.add(new TraceResponse.TracePath(List.copyOf(path), pathAmount(path, outgoing)));
            return;
        }
        if (depth == maxDepth) {
            return;
        }
        for (Transaction tx : outgoing.getOrDefault(current, List.of())) {
            String next = tx.getReceiverAccount().getAccountNumber();
            if (!reachable.contains(next) || visited.contains(next)) {
                continue;
            }
            visited.add(next);
            path.add(next);
            dfsTarget(next, target, outgoing, reachable, maxDepth, depth + 1, path, visited, paths);
            path.remove(path.size() - 1);
            visited.remove(next);
        }
    }

    private List<TraceResponse.TracePath> collectTerminalPaths(
        String source,
        Map<String, List<Transaction>> outgoing,
        Set<String> reachable,
        Map<String, Integer> reachOut,
        int maxDepth
    ) {
        List<TraceResponse.TracePath> paths = new ArrayList<>();
        List<String> current = new ArrayList<>();
        current.add(source);
        Set<String> visited = new LinkedHashSet<>();
        visited.add(source);
        dfsTerminal(source, outgoing, reachable, reachOut, maxDepth, 0, current, visited, paths);
        return paths;
    }

    private void dfsTerminal(
        String current,
        Map<String, List<Transaction>> outgoing,
        Set<String> reachable,
        Map<String, Integer> reachOut,
        int maxDepth,
        int depth,
        List<String> path,
        Set<String> visited,
        List<TraceResponse.TracePath> paths
    ) {
        if (paths.size() >= MAX_PATHS || depth > maxDepth) {
            return;
        }
        int out = reachOut.getOrDefault(current, 0);
        if (out == 0 && path.size() > 1) {
            paths.add(new TraceResponse.TracePath(List.copyOf(path), pathAmount(path, outgoing)));
            return;
        }
        if (depth == maxDepth) {
            return;
        }
        for (Transaction tx : outgoing.getOrDefault(current, List.of())) {
            String next = tx.getReceiverAccount().getAccountNumber();
            if (!reachable.contains(next) || visited.contains(next)) {
                continue;
            }
            visited.add(next);
            path.add(next);
            dfsTerminal(next, outgoing, reachable, reachOut, maxDepth, depth + 1, path, visited, paths);
            path.remove(path.size() - 1);
            visited.remove(next);
        }
    }

    private BigDecimal pathAmount(List<String> path, Map<String, List<Transaction>> outgoing) {
        BigDecimal total = BigDecimal.ZERO;
        for (int i = 0; i < path.size() - 1; i++) {
            String from = path.get(i);
            String to = path.get(i + 1);
            for (Transaction tx : outgoing.getOrDefault(from, List.of())) {
                if (tx.getReceiverAccount().getAccountNumber().equals(to)) {
                    total = total.add(tx.getAmount());
                    break;
                }
            }
        }
        return scale2(total);
    }

    private TraceResponse.TraceAccount toAccount(
        Account account,
        int inDegree,
        int outDegree,
        String role
    ) {
        return new TraceResponse.TraceAccount(
            account.getId(),
            account.getAccountNumber(),
            account.getAccountType(),
            scale2(account.getRiskScore()),
            account.getRiskTier(),
            account.isSynthetic(),
            inDegree,
            outDegree,
            role
        );
    }

    private TraceResponse.TraceEdge toEdge(Transaction tx) {
        return new TraceResponse.TraceEdge(
            tx.getId(),
            tx.getSenderAccount().getAccountNumber(),
            tx.getReceiverAccount().getAccountNumber(),
            scale2(tx.getAmount()),
            tx.getCurrency(),
            tx.getTxTimestamp(),
            scale2(tx.getRiskScore()),
            tx.isFlagged(),
            tx.isSynthetic()
        );
    }

    private static String roleOf(String source, int inDegree, int outDegree) {
        if (inDegree == 0 && outDegree > 0) {
            return "ORIGINATOR";
        }
        if (inDegree >= 2 && outDegree == 0) {
            return "COLLECTOR";
        }
        if (inDegree > 0 && outDegree > 0) {
            return "INTERMEDIARY";
        }
        return "BENEFICIARY";
    }

    private static int clampDepth(Integer maxDepth) {
        if (maxDepth == null) {
            return DEFAULT_MAX_DEPTH;
        }
        return Math.max(1, Math.min(maxDepth, MAX_MAX_DEPTH));
    }

    private static BigDecimal scale2(BigDecimal value) {
        if (value == null) {
            return BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
        }
        return value.setScale(2, RoundingMode.HALF_UP);
    }

    private static String trimToNull(String value) {
        if (value == null || value.isBlank()) {
            return null;
        }
        return value.trim();
    }
}
