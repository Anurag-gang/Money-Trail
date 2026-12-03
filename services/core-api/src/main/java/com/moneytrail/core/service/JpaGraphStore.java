package com.moneytrail.core.service;

import com.moneytrail.core.domain.Account;
import com.moneytrail.core.domain.Transaction;
import com.moneytrail.core.repository.TransactionRepository;
import com.moneytrail.core.web.dto.GraphRebuildResponse;
import com.moneytrail.core.web.dto.NetworkGraphResponse;
import java.math.BigDecimal;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

@Component
public class JpaGraphStore implements GraphStore {

    private static final int DEFAULT_LIMIT = 100;
    private static final int MAX_LIMIT = 500;

    private final TransactionRepository transactionRepository;

    public JpaGraphStore(TransactionRepository transactionRepository) {
        this.transactionRepository = transactionRepository;
    }

    @Override
    @Transactional(readOnly = true)
    public NetworkGraphResponse graph(GraphQuery query) {
        int limit = clampLimit(query.limit());
        String accountId = trimToNull(query.accountId());
        String search = trimToNull(query.search());
        String riskTier = trimToNull(query.riskTier());

        List<Transaction> selected = transactionRepository.findAllWithAccountsOrderByTxTimestampAsc()
            .stream()
            .filter(tx -> matchesAccount(tx, accountId))
            .filter(tx -> matchesSearch(tx, search))
            .filter(tx -> matchesRiskTier(tx, riskTier))
            .limit(limit)
            .toList();

        Map<String, Account> accounts = new LinkedHashMap<>();
        Map<String, Integer> inDegree = new HashMap<>();
        Map<String, Integer> outDegree = new HashMap<>();

        for (Transaction tx : selected) {
            Account sender = tx.getSenderAccount();
            Account receiver = tx.getReceiverAccount();
            accounts.putIfAbsent(sender.getAccountNumber(), sender);
            accounts.putIfAbsent(receiver.getAccountNumber(), receiver);
            outDegree.merge(sender.getAccountNumber(), 1, Integer::sum);
            inDegree.merge(receiver.getAccountNumber(), 1, Integer::sum);
        }

        List<NetworkGraphResponse.NetworkNode> nodes = accounts.values().stream()
            .sorted(Comparator.comparing(Account::getAccountNumber))
            .map(account -> toNode(account, inDegree, outDegree))
            .toList();

        List<NetworkGraphResponse.NetworkEdge> edges = selected.stream()
            .map(this::toEdge)
            .toList();

        String backend = query.backend() == null || query.backend().isBlank()
            ? "networkx"
            : query.backend().trim().toLowerCase(Locale.ROOT);

        return new NetworkGraphResponse(backend, nodes.size(), edges.size(), nodes, edges);
    }

    @Override
    @Transactional(readOnly = true)
    public GraphRebuildResponse rebuild() {
        List<Transaction> transactions = transactionRepository.findAllWithAccountsOrderByTxTimestampAsc();
        Map<String, Boolean> accounts = new LinkedHashMap<>();
        for (Transaction tx : transactions) {
            accounts.put(tx.getSenderAccount().getAccountNumber(), Boolean.TRUE);
            accounts.put(tx.getReceiverAccount().getAccountNumber(), Boolean.TRUE);
        }
        return new GraphRebuildResponse(
            "SYNCED",
            "networkx",
            accounts.size(),
            transactions.size(),
            true
        );
    }

    private NetworkGraphResponse.NetworkNode toNode(
        Account account,
        Map<String, Integer> inDegree,
        Map<String, Integer> outDegree
    ) {
        int incoming = inDegree.getOrDefault(account.getAccountNumber(), 0);
        int outgoing = outDegree.getOrDefault(account.getAccountNumber(), 0);
        return new NetworkGraphResponse.NetworkNode(
            account.getId(),
            account.getAccountNumber(),
            account.getAccountType(),
            account.getRiskScore() == null ? BigDecimal.ZERO : account.getRiskScore(),
            account.getRiskTier(),
            account.isSynthetic(),
            incoming,
            outgoing,
            incoming + outgoing
        );
    }

    private NetworkGraphResponse.NetworkEdge toEdge(Transaction tx) {
        return new NetworkGraphResponse.NetworkEdge(
            tx.getId(),
            tx.getSenderAccount().getAccountNumber(),
            tx.getReceiverAccount().getAccountNumber(),
            tx.getSenderAccount().getAccountNumber(),
            tx.getReceiverAccount().getAccountNumber(),
            tx.getAmount(),
            tx.getCurrency(),
            tx.getTxTimestamp(),
            tx.getRiskScore() == null ? BigDecimal.ZERO : tx.getRiskScore(),
            tx.isFlagged(),
            tx.isSynthetic()
        );
    }

    private static boolean matchesAccount(Transaction tx, String accountId) {
        if (accountId == null) {
            return true;
        }
        return accountId.equalsIgnoreCase(tx.getSenderAccount().getAccountNumber())
            || accountId.equalsIgnoreCase(tx.getReceiverAccount().getAccountNumber());
    }

    private static boolean matchesSearch(Transaction tx, String search) {
        if (search == null) {
            return true;
        }
        String needle = search.toLowerCase(Locale.ROOT);
        return tx.getSenderAccount().getAccountNumber().toLowerCase(Locale.ROOT).contains(needle)
            || tx.getReceiverAccount().getAccountNumber().toLowerCase(Locale.ROOT).contains(needle);
    }

    private static boolean matchesRiskTier(Transaction tx, String riskTier) {
        if (riskTier == null) {
            return true;
        }
        return riskTier.equalsIgnoreCase(tx.getSenderAccount().getRiskTier())
            || riskTier.equalsIgnoreCase(tx.getReceiverAccount().getRiskTier());
    }

    private static int clampLimit(int limit) {
        if (limit <= 0) {
            return DEFAULT_LIMIT;
        }
        return Math.min(limit, MAX_LIMIT);
    }

    private static String trimToNull(String value) {
        if (value == null || value.isBlank()) {
            return null;
        }
        return value.trim();
    }
}
