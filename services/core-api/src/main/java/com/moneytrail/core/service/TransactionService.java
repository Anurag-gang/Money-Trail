package com.moneytrail.core.service;

import com.moneytrail.core.domain.Account;
import com.moneytrail.core.domain.Customer;
import com.moneytrail.core.domain.SimulationScenario;
import com.moneytrail.core.domain.Transaction;
import com.moneytrail.core.repository.AccountRepository;
import com.moneytrail.core.repository.CustomerRepository;
import com.moneytrail.core.repository.SimulationScenarioRepository;
import com.moneytrail.core.repository.TransactionFilter;
import com.moneytrail.core.repository.TransactionRepository;
import com.moneytrail.core.repository.TransactionSpecifications;
import com.moneytrail.core.stream.EventStreamService;
import com.moneytrail.core.stream.StreamEvent;
import com.moneytrail.core.web.dto.BatchTransactionRequest;
import com.moneytrail.core.web.dto.BatchTransactionResponse;
import com.moneytrail.core.web.dto.PageResponse;
import com.moneytrail.core.web.dto.TransactionImportResult;
import com.moneytrail.core.web.dto.TransactionRequest;
import com.moneytrail.core.web.dto.TransactionResponse;
import com.moneytrail.core.web.exception.ApiBadRequestException;
import com.moneytrail.core.web.exception.ApiNotFoundException;
import java.io.IOException;
import java.io.InputStream;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class TransactionService {

    private static final int DEFAULT_PAGE_SIZE = 50;
    private static final int MAX_PAGE_SIZE = 200;
    private static final int EXPORT_LIMIT = 10_000;
    private static final int MAX_ERRORS = 50;
    private static final int MAX_DESCRIPTION = 500;
    private static final BigDecimal HIGH_VALUE_THRESHOLD = new BigDecimal("80000");
    private static final Instant DATASET_EPOCH = Instant.parse("2024-01-01T00:00:00Z");

    private static final Set<String> TX_TYPES = Set.of(
        "TRANSFER", "WIRE", "ACH", "CASH_OUT", "CASH_IN", "PAYMENT", "DEBIT"
    );
    private static final Set<String> CHANNELS = Set.of(
        "API", "WEB", "MOBILE", "WIRE", "CSV_IMPORT", "SIMULATION", "DATASET_IMPORT"
    );
    private static final Set<String> STATUSES = Set.of(
        "PENDING", "COMPLETED", "FLAGGED", "BLOCKED", "FAILED"
    );
    private static final Set<String> SORTABLE = Set.of(
        "txTimestamp", "amount", "riskScore", "createdAt", "status", "currency", "txType", "channel"
    );
    private static final List<DateTimeFormatter> LOCAL_FORMATS = List.of(
        DateTimeFormatter.ISO_LOCAL_DATE_TIME,
        DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss"),
        DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss")
    );
    private static final String CSV_HEADER = String.join(",",
        "id", "idempotencyKey", "senderAccountNumber", "receiverAccountNumber", "amount",
        "currency", "txType", "channel", "status", "txTimestamp", "riskScore",
        "isFlagged", "isSynthetic", "datasetSource", "description"
    );

    private final TransactionRepository transactionRepository;
    private final AccountRepository accountRepository;
    private final CustomerRepository customerRepository;
    private final SimulationScenarioRepository simulationScenarioRepository;
    private final EventStreamService eventStreamService;
    private org.springframework.beans.factory.ObjectProvider<DetectionService> detectionServiceProvider;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    public void setDetectionServiceProvider(
        org.springframework.beans.factory.ObjectProvider<DetectionService> detectionServiceProvider
    ) {
        this.detectionServiceProvider = detectionServiceProvider;
    }

    public TransactionService(
        TransactionRepository transactionRepository,
        AccountRepository accountRepository,
        CustomerRepository customerRepository,
        SimulationScenarioRepository simulationScenarioRepository,
        EventStreamService eventStreamService
    ) {
        this.transactionRepository = transactionRepository;
        this.accountRepository = accountRepository;
        this.customerRepository = customerRepository;
        this.simulationScenarioRepository = simulationScenarioRepository;
        this.eventStreamService = eventStreamService;
    }

    @Transactional(readOnly = true)
    public PageResponse<TransactionResponse> list(
        TransactionFilter filter,
        int page,
        int size,
        String sort,
        String direction
    ) {
        Pageable pageable = pageable(page, size, sort, direction);
        Page<Transaction> result = transactionRepository.findAll(
            TransactionSpecifications.matching(filter),
            pageable
        );
        return PageResponse.from(result.map(TransactionResponse::from));
    }

    @Transactional(readOnly = true)
    public TransactionResponse get(UUID id) {
        Transaction transaction = transactionRepository.findById(id)
            .orElseThrow(() -> new ApiNotFoundException("Transaction not found."));
        return TransactionResponse.from(transaction);
    }

    @Transactional
    public TransactionResponse create(TransactionRequest request) {
        BigDecimal amount = request.amount();
        if (amount == null || amount.compareTo(BigDecimal.ZERO) <= 0) {
            throw new ApiBadRequestException("Amount must be greater than zero.");
        }

        String idempotencyKey = request.idempotencyKey() == null || request.idempotencyKey().isBlank()
            ? "api-" + UUID.randomUUID()
            : request.idempotencyKey().trim();
        Transaction existing = transactionRepository.findByIdempotencyKey(idempotencyKey).orElse(null);
        if (existing != null) {
            return TransactionResponse.from(existing);
        }

        boolean synthetic = Boolean.TRUE.equals(request.isSynthetic());
        Account sender = resolveAccount(request.senderAccountId(), request.senderAccountNumber(), synthetic);
        Account receiver = resolveAccount(request.receiverAccountId(), request.receiverAccountNumber(), synthetic);
        if (sender.getAccountNumber().equals(receiver.getAccountNumber())) {
            throw new ApiBadRequestException("Sender and receiver accounts must differ.");
        }

        SimulationScenario scenario = null;
        if (request.scenarioId() != null) {
            scenario = simulationScenarioRepository.findById(request.scenarioId())
                .orElseThrow(() -> new ApiBadRequestException("Unknown simulation scenario."));
        }

        boolean highValue = amount.compareTo(HIGH_VALUE_THRESHOLD) >= 0;
        Transaction tx = new Transaction();
        tx.setIdempotencyKey(idempotencyKey);
        tx.setSenderAccount(sender);
        tx.setReceiverAccount(receiver);
        tx.setAmount(amount);
        tx.setCurrency(request.currency() == null ? "USD" : request.currency());
        tx.setTxType(request.txType() == null ? "TRANSFER" : request.txType());
        tx.setChannel(request.channel() == null ? "API" : request.channel());
        tx.setStatus(highValue && synthetic ? "FLAGGED" : "COMPLETED");
        tx.setTxTimestamp(request.txTimestamp() == null
            ? Instant.now()
            : request.txTimestamp().toInstant());
        tx.setRiskScore(highValue ? new BigDecimal("95.00") : new BigDecimal("15.00"));
        tx.setFlagged(highValue);
        tx.setSynthetic(synthetic);
        tx.setDatasetSource(synthetic ? "SIMULATION" : "API");
        tx.setScenario(scenario);
        tx.setDescription(request.description() == null
            ? (synthetic ? "Synthetic transaction" : "API transaction")
            : request.description());

        Transaction saved = transactionRepository.save(tx);
        if (detectionServiceProvider != null) {
            DetectionService detectionService = detectionServiceProvider.getIfAvailable();
            if (detectionService != null) {
                detectionService.evaluateTransaction(saved);
            }
        }
        publishTransactionEvent(saved);
        return TransactionResponse.from(saved);
    }

    @Transactional
    public BatchTransactionResponse createBatch(BatchTransactionRequest request) {
        List<TransactionRequest> items = request.transactions();
        List<TransactionResponse> created = new ArrayList<>(items.size());
        for (TransactionRequest item : items) {
            created.add(create(item));
        }
        return new BatchTransactionResponse(items.size(), created.size(), created);
    }

    private void publishTransactionEvent(Transaction transaction) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("transactionId", transaction.getId().toString());
        payload.put("idempotencyKey", transaction.getIdempotencyKey());
        payload.put("amount", transaction.getAmount().toPlainString());
        payload.put("currency", transaction.getCurrency());
        payload.put("status", transaction.getStatus());
        payload.put("riskScore", transaction.getRiskScore() == null ? null : transaction.getRiskScore().toPlainString());
        payload.put("isFlagged", transaction.isFlagged());
        payload.put("isSynthetic", transaction.isSynthetic());
        if (transaction.getScenario() != null) {
            payload.put("scenarioId", transaction.getScenario().getId().toString());
            payload.put("scenarioName", transaction.getScenario().getName());
        }
        StreamEvent event = StreamEvent.of(
            transaction.isSynthetic() ? "transaction.synthetic" : "transaction.created",
            "TRANSACTION",
            transaction.getId().toString(),
            transaction.isFlagged() ? "high" : "info",
            payload
        );
        eventStreamService.publishLocal(event);
    }

    @Transactional(readOnly = true)
    public String exportCsv(TransactionFilter filter, String sort, String direction) {
        Pageable pageable = PageRequest.of(0, EXPORT_LIMIT, sortFor(sort, direction));
        List<Transaction> transactions = transactionRepository.findAll(
            TransactionSpecifications.matching(filter),
            pageable
        ).getContent();

        StringBuilder csv = new StringBuilder(CSV_HEADER).append('\n');
        for (Transaction tx : transactions) {
            List<String> cells = new ArrayList<>(15);
            cells.add(tx.getId().toString());
            cells.add(tx.getIdempotencyKey());
            cells.add(tx.getSenderAccount().getAccountNumber());
            cells.add(tx.getReceiverAccount().getAccountNumber());
            cells.add(tx.getAmount().toPlainString());
            cells.add(tx.getCurrency());
            cells.add(tx.getTxType());
            cells.add(tx.getChannel());
            cells.add(tx.getStatus());
            cells.add(tx.getTxTimestamp().toString());
            cells.add(tx.getRiskScore().toPlainString());
            cells.add(Boolean.toString(tx.isFlagged()));
            cells.add(Boolean.toString(tx.isSynthetic()));
            cells.add(tx.getDatasetSource() == null ? "" : tx.getDatasetSource());
            cells.add(tx.getDescription() == null ? "" : tx.getDescription());
            csv.append(CsvSupport.writeRow(cells)).append('\n');
        }
        return csv.toString();
    }

    @Transactional
    public TransactionImportResult importCsv(InputStream inputStream) {
        List<List<String>> rows = CsvSupport.parse(read(inputStream));
        if (rows.isEmpty()) {
            throw new ApiBadRequestException("CSV file is empty.");
        }
        Map<String, Integer> header = headerIndex(rows.get(0));
        requireHeaders(header, "senderaccountnumber", "receiveraccountnumber", "amount");

        int imported = 0;
        int skipped = 0;
        int failed = 0;
        List<String> errors = new ArrayList<>();

        for (int index = 1; index < rows.size(); index++) {
            List<String> row = rows.get(index);
            if (isBlank(row)) {
                continue;
            }
            int line = index + 1;
            try {
                String senderNumber = required(row, header, "senderaccountnumber");
                String receiverNumber = required(row, header, "receiveraccountnumber");
                Account sender = accountRepository.findByAccountNumber(senderNumber)
                    .orElseThrow(() -> new IllegalArgumentException("Unknown sender account " + senderNumber));
                Account receiver = accountRepository.findByAccountNumber(receiverNumber)
                    .orElseThrow(() -> new IllegalArgumentException("Unknown receiver account " + receiverNumber));
                if (sender.getAccountNumber().equals(receiver.getAccountNumber())) {
                    throw new IllegalArgumentException("Sender and receiver accounts must differ");
                }

                BigDecimal amount = positiveAmount(optional(row, header, "amount"));
                String idempotencyKey = optional(row, header, "idempotencykey");
                if (idempotencyKey != null && !idempotencyKey.isBlank()) {
                    if (transactionRepository.findByIdempotencyKey(idempotencyKey).isPresent()) {
                        skipped++;
                        continue;
                    }
                } else {
                    idempotencyKey = "csv-" + UUID.randomUUID();
                }

                Transaction tx = new Transaction();
                tx.setIdempotencyKey(idempotencyKey);
                tx.setSenderAccount(sender);
                tx.setReceiverAccount(receiver);
                tx.setAmount(amount);
                tx.setCurrency(currency(optional(row, header, "currency")));
                tx.setTxType(txType(optional(row, header, "txtype")));
                tx.setChannel(channel(optional(row, header, "channel"), "CSV_IMPORT"));
                tx.setStatus(status(optional(row, header, "status")));
                tx.setTxTimestamp(parseTimestamp(optional(row, header, "txtimestamp"), Instant.now()));
                tx.setRiskScore(riskScore(optional(row, header, "riskscore")));
                tx.setFlagged(parseBoolean(optional(row, header, "isflagged")));
                tx.setSynthetic(parseBoolean(optional(row, header, "issynthetic")));
                tx.setDatasetSource(truncate(optional(row, header, "datasetsource"), 64));
                tx.setDescription(truncate(optional(row, header, "description"), MAX_DESCRIPTION));
                transactionRepository.save(tx);
                imported++;
            } catch (RuntimeException ex) {
                failed++;
                addError(errors, "Line " + line + ": " + ex.getMessage());
            }
        }

        return new TransactionImportResult(imported, skipped, failed, List.copyOf(errors));
    }

    @Transactional
    public TransactionImportResult importDataset(DatasetFormat format, InputStream inputStream) {
        return importDataset(format, inputStream, null);
    }

    @Transactional
    public TransactionImportResult importDataset(
        DatasetFormat format,
        InputStream inputStream,
        InputStream alertsStream
    ) {
        List<List<String>> rows = CsvSupport.parse(read(inputStream));
        if (rows.isEmpty()) {
            throw new ApiBadRequestException("Dataset file is empty.");
        }
        Map<String, Integer> header = headerIndex(rows.get(0));
        return switch (format) {
            case PAYSIM -> importPaySim(rows, header);
            case AMLSIM -> importAmlSim(rows, header, parseAlertedAccounts(alertsStream));
        };
    }

    private Set<String> parseAlertedAccounts(InputStream alertsStream) {
        if (alertsStream == null) {
            return Set.of();
        }
        List<List<String>> rows = CsvSupport.parse(read(alertsStream));
        if (rows.isEmpty()) {
            return Set.of();
        }
        Map<String, Integer> header = headerIndex(rows.get(0));
        Integer accountIndex = header.get("accountid");
        if (accountIndex == null) {
            throw new ApiBadRequestException("Alerts file is missing required column: ACCOUNT_ID");
        }
        Set<String> accounts = new HashSet<>();
        for (int index = 1; index < rows.size(); index++) {
            List<String> row = rows.get(index);
            if (accountIndex < row.size() && row.get(accountIndex) != null && !row.get(accountIndex).isBlank()) {
                accounts.add(row.get(accountIndex).trim());
            }
        }
        return accounts;
    }

    private TransactionImportResult importPaySim(List<List<String>> rows, Map<String, Integer> header) {
        requireHeaders(header, "step", "type", "amount", "nameorig", "namedest");
        Map<String, Account> accountCache = new HashMap<>();
        int imported = 0;
        int skipped = 0;
        int failed = 0;
        List<String> errors = new ArrayList<>();

        for (int index = 1; index < rows.size(); index++) {
            List<String> row = rows.get(index);
            if (isBlank(row)) {
                continue;
            }
            int line = index + 1;
            try {
                long step = Long.parseLong(required(row, header, "step"));
                String type = txType(required(row, header, "type"));
                BigDecimal amount = positiveAmount(required(row, header, "amount"));
                String origin = required(row, header, "nameorig");
                String destination = required(row, header, "namedest");
                boolean fraud = parseBoolean(optional(row, header, "isfraud"));

                String key = "paysim-" + sha256(
                    step + "|" + type + "|" + amount.toPlainString() + "|" + origin + "|" + destination + "|" + index
                );
                if (transactionRepository.findByIdempotencyKey(key).isPresent()) {
                    skipped++;
                    continue;
                }

                Account sender = ensureDatasetAccount("PAYSIM", origin, fraud, accountCache);
                Account receiver = ensureDatasetAccount("PAYSIM", destination, fraud, accountCache);
                if (sender.getAccountNumber().equals(receiver.getAccountNumber())) {
                    skipped++;
                    continue;
                }

                transactionRepository.save(buildDatasetTransaction(
                    key,
                    sender,
                    receiver,
                    amount,
                    type,
                    fraud ? "FLAGGED" : "COMPLETED",
                    DATASET_EPOCH.plus(step, ChronoUnit.HOURS),
                    fraud,
                    "PAYSIM",
                    "PaySim " + type + " " + origin + " -> " + destination
                ));
                imported++;
            } catch (RuntimeException ex) {
                failed++;
                addError(errors, "Line " + line + ": " + ex.getMessage());
            }
        }
        return new TransactionImportResult(imported, skipped, failed, List.copyOf(errors));
    }

    private TransactionImportResult importAmlSim(
        List<List<String>> rows,
        Map<String, Integer> header,
        Set<String> alertedAccounts
    ) {
        requireAnyHeader(header, "senderaccountid", "accountid");
        requireAnyHeader(header, "receiveraccountid", "counterpartyaccountnum");
        requireAnyHeader(header, "txamount", "txnamountorig");
        Map<String, Account> accountCache = new HashMap<>();
        int imported = 0;
        int skipped = 0;
        int failed = 0;
        List<String> errors = new ArrayList<>();

        for (int index = 1; index < rows.size(); index++) {
            List<String> row = rows.get(index);
            if (isBlank(row)) {
                continue;
            }
            int line = index + 1;
            try {
                String senderId = firstPresent(row, header, "senderaccountid", "accountid");
                String receiverId = firstPresent(row, header, "receiveraccountid", "counterpartyaccountnum");
                BigDecimal amount = positiveAmount(firstPresent(row, header, "txamount", "txnamountorig"));
                String type = txType(firstPresent(row, header, "txtype", "txnsourcetypecode"));
                boolean fraud = parseBoolean(optional(row, header, "isfraud"))
                    || parseBoolean(optional(row, header, "islaundering"))
                    || optional(row, header, "alertid") != null
                    || alertedAccounts.contains(senderId)
                    || alertedAccounts.contains(receiverId);
                String txId = firstPresent(row, header, "txid", "txnid");
                String key = "amlsim-" + sha256(
                    (txId == null ? senderId + "|" + receiverId + "|" + amount.toPlainString() : txId) + "|" + index
                );
                if (transactionRepository.findByIdempotencyKey(key).isPresent()) {
                    skipped++;
                    continue;
                }

                Account sender = ensureDatasetAccount("AMLSIM", senderId, fraud, accountCache);
                Account receiver = ensureDatasetAccount("AMLSIM", receiverId, fraud, accountCache);
                if (sender.getAccountNumber().equals(receiver.getAccountNumber())) {
                    skipped++;
                    continue;
                }

                Instant timestamp = datasetTimestamp(firstPresent(row, header, "timestamp", "start"));
                transactionRepository.save(buildDatasetTransaction(
                    key,
                    sender,
                    receiver,
                    amount,
                    type,
                    fraud ? "FLAGGED" : "COMPLETED",
                    timestamp,
                    fraud,
                    "IBM_AMLSIM",
                    "IBM AMLSim " + type + " " + senderId + " -> " + receiverId
                ));
                imported++;
            } catch (RuntimeException ex) {
                failed++;
                addError(errors, "Line " + line + ": " + ex.getMessage());
            }
        }
        return new TransactionImportResult(imported, skipped, failed, List.copyOf(errors));
    }

    private Transaction buildDatasetTransaction(
        String idempotencyKey,
        Account sender,
        Account receiver,
        BigDecimal amount,
        String txType,
        String status,
        Instant timestamp,
        boolean flagged,
        String datasetSource,
        String description
    ) {
        Transaction tx = new Transaction();
        tx.setIdempotencyKey(idempotencyKey);
        tx.setSenderAccount(sender);
        tx.setReceiverAccount(receiver);
        tx.setAmount(amount);
        tx.setCurrency("USD");
        tx.setTxType(txType);
        tx.setChannel("DATASET_IMPORT");
        tx.setStatus(status);
        tx.setTxTimestamp(timestamp);
        tx.setRiskScore(flagged ? new BigDecimal("90.00") : new BigDecimal("15.00"));
        tx.setFlagged(flagged);
        tx.setSynthetic(true);
        tx.setDatasetSource(datasetSource);
        tx.setDescription(truncate(description, MAX_DESCRIPTION));
        return tx;
    }

    private Account ensureDatasetAccount(
        String prefix,
        String rawId,
        boolean highRisk,
        Map<String, Account> cache
    ) {
        String accountNumber = prefix + "-" + sanitizeAccountId(rawId);
        Account cached = cache.get(accountNumber);
        if (cached != null) {
            return cached;
        }
        Account account = accountRepository.findByAccountNumber(accountNumber).orElseGet(() -> {
            String riskTier = highRisk ? "HIGH" : "LOW";
            Customer customer = new Customer();
            customer.setExternalRef("dataset-" + accountNumber);
            customer.setFullName("Dataset account " + rawId);
            customer.setCustomerType("SYNTHETIC");
            customer.setCountryCode("US");
            customer.setKycStatus("VERIFIED");
            customer.setRiskTier(riskTier);
            customer.setSynthetic(true);
            customerRepository.save(customer);

            Account created = new Account();
            created.setCustomer(customer);
            created.setAccountNumber(accountNumber);
            created.setAccountType("WALLET");
            created.setCurrency("USD");
            created.setBalance(BigDecimal.ZERO);
            created.setStatus("ACTIVE");
            created.setRiskScore(highRisk ? new BigDecimal("85.00") : new BigDecimal("15.00"));
            created.setRiskTier(riskTier);
            created.setSynthetic(true);
            created.setLastActivityAt(Instant.now());
            return accountRepository.save(created);
        });
        cache.put(accountNumber, account);
        return account;
    }

    private Account resolveAccount(UUID accountId, String accountNumber, boolean synthetic) {
        if (accountId != null) {
            return accountRepository.findById(accountId)
                .orElseThrow(() -> new ApiBadRequestException("Unknown account " + accountId));
        }
        if (accountNumber == null || accountNumber.isBlank()) {
            throw new ApiBadRequestException("Account number is required.");
        }
        String normalized = accountNumber.trim();
        return accountRepository.findByAccountNumber(normalized)
            .orElseGet(() -> createApiAccount(normalized, synthetic));
    }

    private Account createApiAccount(String accountNumber, boolean synthetic) {
        Customer customer = new Customer();
        customer.setExternalRef("api-" + accountNumber);
        customer.setFullName("API account " + accountNumber);
        customer.setCustomerType(synthetic ? "SYNTHETIC" : "INDIVIDUAL");
        customer.setCountryCode("US");
        customer.setKycStatus("VERIFIED");
        customer.setRiskTier(synthetic ? "MEDIUM" : "LOW");
        customer.setSynthetic(synthetic);
        customerRepository.save(customer);

        Account account = new Account();
        account.setCustomer(customer);
        account.setAccountNumber(accountNumber);
        account.setAccountType("WALLET");
        account.setCurrency("USD");
        account.setBalance(BigDecimal.ZERO);
        account.setStatus("ACTIVE");
        account.setRiskScore(synthetic ? new BigDecimal("50.00") : new BigDecimal("15.00"));
        account.setRiskTier(synthetic ? "MEDIUM" : "LOW");
        account.setSynthetic(synthetic);
        account.setLastActivityAt(Instant.now());
        return accountRepository.save(account);
    }

    private Pageable pageable(int page, int size, String sort, String direction) {
        int safePage = Math.max(page, 0);
        int safeSize = size <= 0 ? DEFAULT_PAGE_SIZE : Math.min(size, MAX_PAGE_SIZE);
        return PageRequest.of(safePage, safeSize, sortFor(sort, direction));
    }

    private Sort sortFor(String sort, String direction) {
        String field = sort == null || !SORTABLE.contains(sort) ? "txTimestamp" : sort;
        Sort.Direction dir = "asc".equalsIgnoreCase(direction) ? Sort.Direction.ASC : Sort.Direction.DESC;
        return Sort.by(dir, field);
    }

    private static Map<String, Integer> headerIndex(List<String> headerRow) {
        Map<String, Integer> header = new LinkedHashMap<>();
        for (int i = 0; i < headerRow.size(); i++) {
            header.put(normalizeHeader(headerRow.get(i)), i);
        }
        return header;
    }

    private static void requireHeaders(Map<String, Integer> header, String... names) {
        Set<String> missing = new HashSet<>();
        for (String name : names) {
            if (!header.containsKey(name)) {
                missing.add(name);
            }
        }
        if (!missing.isEmpty()) {
            throw new ApiBadRequestException("Missing required CSV column(s): " + String.join(", ", missing));
        }
    }

    private static void requireAnyHeader(Map<String, Integer> header, String... names) {
        for (String name : names) {
            if (header.containsKey(name)) {
                return;
            }
        }
        throw new ApiBadRequestException(
            "Missing required CSV column; expected one of: " + String.join(", ", names)
        );
    }

    private static String firstPresent(List<String> row, Map<String, Integer> header, String... names) {
        for (String name : names) {
            String value = optional(row, header, name);
            if (value != null) {
                return value;
            }
        }
        return null;
    }

    private static String normalizeHeader(String value) {
        return value == null ? "" : value.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]", "");
    }

    private static String optional(List<String> row, Map<String, Integer> header, String name) {
        Integer index = header.get(name);
        if (index == null || index >= row.size()) {
            return null;
        }
        String value = row.get(index);
        return value == null || value.isBlank() ? null : value.trim();
    }

    private static String required(List<String> row, Map<String, Integer> header, String name) {
        String value = optional(row, header, name);
        if (value == null) {
            throw new IllegalArgumentException("Missing value for " + name);
        }
        return value;
    }

    private static boolean isBlank(List<String> row) {
        return row.stream().allMatch(cell -> cell == null || cell.isBlank());
    }

    private static BigDecimal positiveAmount(String raw) {
        if (raw == null) {
            throw new IllegalArgumentException("Missing amount");
        }
        BigDecimal amount;
        try {
            amount = new BigDecimal(raw.trim());
        } catch (NumberFormatException ex) {
            throw new IllegalArgumentException("Invalid amount: " + raw);
        }
        if (amount.signum() <= 0) {
            throw new IllegalArgumentException("Amount must be greater than zero");
        }
        return amount;
    }

    private static String currency(String raw) {
        String value = raw == null ? "USD" : raw.trim().toUpperCase(Locale.ROOT);
        if (!value.matches("^[A-Z]{3}$")) {
            throw new IllegalArgumentException("Invalid currency: " + raw);
        }
        return value;
    }

    private static String txType(String raw) {
        String value = raw == null ? "TRANSFER" : raw.trim().toUpperCase(Locale.ROOT);
        value = switch (value) {
            case "DEPOSIT", "CREDIT" -> "CASH_IN";
            case "WITHDRAWAL", "WITHDRAW", "CASH-OUT" -> "CASH_OUT";
            case "CASH-IN" -> "CASH_IN";
            case "CHECK" -> "PAYMENT";
            default -> value;
        };
        if (!TX_TYPES.contains(value)) {
            throw new IllegalArgumentException("Invalid transaction type: " + raw);
        }
        return value;
    }

    private static String channel(String raw, String fallback) {
        String value = raw == null ? fallback : raw.trim().toUpperCase(Locale.ROOT);
        if (!CHANNELS.contains(value)) {
            throw new IllegalArgumentException("Invalid channel: " + raw);
        }
        return value;
    }

    private static String status(String raw) {
        String value = raw == null ? "COMPLETED" : raw.trim().toUpperCase(Locale.ROOT);
        if (!STATUSES.contains(value)) {
            throw new IllegalArgumentException("Invalid status: " + raw);
        }
        return value;
    }

    private static BigDecimal riskScore(String raw) {
        if (raw == null) {
            return BigDecimal.ZERO;
        }
        BigDecimal value;
        try {
            value = new BigDecimal(raw.trim());
        } catch (NumberFormatException ex) {
            throw new IllegalArgumentException("Invalid risk score: " + raw);
        }
        if (value.signum() < 0 || value.compareTo(new BigDecimal("100")) > 0) {
            throw new IllegalArgumentException("Risk score must be between 0 and 100");
        }
        return value;
    }

    private static boolean parseBoolean(String raw) {
        if (raw == null) {
            return false;
        }
        String value = raw.trim().toLowerCase(Locale.ROOT);
        return "true".equals(value) || "1".equals(value) || "yes".equals(value) || "y".equals(value);
    }

    private static Instant parseTimestamp(String raw, Instant fallback) {
        if (raw == null) {
            return fallback;
        }
        String value = raw.trim();
        try {
            return Instant.parse(value);
        } catch (DateTimeParseException ignored) {
            // try the next representation
        }
        try {
            return OffsetDateTime.parse(value).toInstant();
        } catch (DateTimeParseException ignored) {
            // try the next representation
        }
        for (DateTimeFormatter formatter : LOCAL_FORMATS) {
            try {
                return LocalDateTime.parse(value, formatter).toInstant(ZoneOffset.UTC);
            } catch (DateTimeParseException ignored) {
                // try the next representation
            }
        }
        throw new IllegalArgumentException("Unparseable timestamp: " + raw);
    }

    private static Instant datasetTimestamp(String raw) {
        if (raw == null) {
            return DATASET_EPOCH;
        }
        String value = raw.trim();
        try {
            return DATASET_EPOCH.plus(Long.parseLong(value), ChronoUnit.HOURS);
        } catch (NumberFormatException ignored) {
            return parseTimestamp(value, DATASET_EPOCH);
        }
    }

    private static String sanitizeAccountId(String rawId) {
        String sanitized = rawId == null ? "UNKNOWN" : rawId.trim().toUpperCase(Locale.ROOT)
            .replaceAll("[^A-Z0-9_-]", "_");
        if (sanitized.isEmpty()) {
            sanitized = "UNKNOWN";
        }
        return sanitized.length() > 40 ? sanitized.substring(0, 40) : sanitized;
    }

    private static String truncate(String value, int maxLength) {
        if (value == null) {
            return null;
        }
        return value.length() <= maxLength ? value : value.substring(0, maxLength);
    }

    private static void addError(List<String> errors, String message) {
        if (errors.size() < MAX_ERRORS) {
            errors.add(message);
        }
    }

    private static String read(InputStream inputStream) {
        try {
            return new String(inputStream.readAllBytes(), StandardCharsets.UTF_8);
        } catch (IOException ex) {
            throw new ApiBadRequestException("Unable to read uploaded file.");
        }
    }

    private static String sha256(String value) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hash = digest.digest(value.getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder(hash.length * 2);
            for (byte b : hash) {
                hex.append(Character.forDigit((b >> 4) & 0xF, 16));
                hex.append(Character.forDigit(b & 0xF, 16));
            }
            return hex.toString();
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException("SHA-256 is not available", ex);
        }
    }
}
