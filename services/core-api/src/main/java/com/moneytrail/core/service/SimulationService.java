package com.moneytrail.core.service;

import com.moneytrail.core.domain.Account;
import com.moneytrail.core.domain.Customer;
import com.moneytrail.core.domain.SimulationScenario;
import com.moneytrail.core.domain.Transaction;
import com.moneytrail.core.repository.AccountRepository;
import com.moneytrail.core.repository.CustomerRepository;
import com.moneytrail.core.repository.SimulationScenarioRepository;
import com.moneytrail.core.repository.TransactionRepository;
import com.moneytrail.core.stream.EventStreamService;
import com.moneytrail.core.stream.StreamEvent;
import com.moneytrail.core.web.dto.SimulationRequest;
import com.moneytrail.core.web.dto.SimulationResponse;
import com.moneytrail.core.web.exception.ApiBadRequestException;
import com.moneytrail.core.web.exception.ApiNotFoundException;
import jakarta.annotation.PreDestroy;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.SplittableRandom;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import org.springframework.stereotype.Service;

@Service
public class SimulationService {

    private static final int DEFAULT_ACCOUNT_COUNT = 20;
    private static final int DEFAULT_TX_COUNT = 100;
    private static final int DEFAULT_SUSPICIOUS_PCT = 15;
    private static final double DEFAULT_SPEED = 10.0;
    private static final long DEFAULT_SEED = 42L;
    private static final int MAX_ACCOUNT_COUNT = 500;
    private static final int MAX_TX_COUNT = 5_000;
    private static final int SYNCHRONOUS_COMPLETION_LIMIT = 100;
    private static final BigDecimal HUNDRED = BigDecimal.valueOf(100);

    private static final Set<String> SCENARIOS = Set.of(
        "normal",
        "money_mule_network",
        "circular_network",
        "rapid_layering",
        "structuring_like",
        "coordinated_cluster",
        "account_takeover"
    );

    private final TransactionRepository transactionRepository;
    private final AccountRepository accountRepository;
    private final CustomerRepository customerRepository;
    private final SimulationScenarioRepository scenarioRepository;
    private final EventStreamService eventStreamService;
    private org.springframework.beans.factory.ObjectProvider<DetectionService> detectionServiceProvider;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    public void setDetectionServiceProvider(
        org.springframework.beans.factory.ObjectProvider<DetectionService> detectionServiceProvider
    ) {
        this.detectionServiceProvider = detectionServiceProvider;
    }
    private final ScheduledExecutorService scheduler = Executors.newSingleThreadScheduledExecutor(runnable -> {
        Thread thread = new Thread(runnable, "simulation-lifecycle");
        thread.setDaemon(true);
        return thread;
    });
    private final Map<UUID, RunState> runs = new ConcurrentHashMap<>();

    public SimulationService(
        TransactionRepository transactionRepository,
        AccountRepository accountRepository,
        CustomerRepository customerRepository,
        SimulationScenarioRepository scenarioRepository,
        EventStreamService eventStreamService
    ) {
        this.transactionRepository = transactionRepository;
        this.accountRepository = accountRepository;
        this.customerRepository = customerRepository;
        this.scenarioRepository = scenarioRepository;
        this.eventStreamService = eventStreamService;
    }

    @PreDestroy
    void shutdown() {
        scheduler.shutdownNow();
    }

    public SimulationResponse start(SimulationRequest request) {
        String scenarioKey = normalizeScenario(request == null ? null : request.scenario());
        int accountCount = clamp(
            request == null ? null : request.accountCount(),
            2,
            MAX_ACCOUNT_COUNT,
            DEFAULT_ACCOUNT_COUNT
        );
        int txCount = clamp(
            request == null ? null : request.txCount(),
            1,
            MAX_TX_COUNT,
            DEFAULT_TX_COUNT
        );
        int suspiciousPct = clamp(
            request == null ? null : request.suspiciousPct(),
            0,
            100,
            DEFAULT_SUSPICIOUS_PCT
        );
        long seed = request == null || request.seed() == null ? DEFAULT_SEED : request.seed();
        double speed = request == null || request.speed() == null
            ? DEFAULT_SPEED
            : Math.max(0.1, request.speed().doubleValue());

        Instant startedAt = Instant.now();
        SimulationScenario scenario = new SimulationScenario();
        scenario.setName(scenarioKey + "-" + UUID.randomUUID().toString().substring(0, 8));
        scenario.setScenarioType(scenarioKey.toUpperCase(Locale.ROOT));
        scenario.setStatus("RUNNING");
        scenario.setSeed(seed);
        scenario.setTargetAccountCount(accountCount);
        scenario.setTargetTransactionCount(txCount);
        scenario.setSuspiciousRatio(
            BigDecimal.valueOf(suspiciousPct).divide(HUNDRED, 4, RoundingMode.HALF_UP)
        );
        scenario.setTxPerSecond(BigDecimal.valueOf(speed).setScale(2, RoundingMode.HALF_UP));
        scenario.setSynthetic(true);
        scenario.setStartedAt(startedAt);
        Map<String, Object> config = new LinkedHashMap<>();
        config.put("scenario", scenarioKey);
        config.put("accountCount", accountCount);
        config.put("txCount", txCount);
        config.put("suspiciousPct", suspiciousPct);
        config.put("speed", speed);
        scenario.setConfig(config);
        scenario = scenarioRepository.save(scenario);

        List<Account> accounts = createAccounts(scenario, accountCount);
        int generated = generateTransactions(scenario, accounts, txCount, seed, suspiciousPct, startedAt);
        scenario.setGeneratedCount(generated);

        boolean completed = txCount <= SYNCHRONOUS_COMPLETION_LIMIT;
        if (completed) {
            scenario.setStatus("COMPLETED");
            scenario.setCompletedAt(Instant.now());
        }
        scenario = scenarioRepository.save(scenario);

        RunState state = new RunState(scenario);
        runs.put(scenario.getId(), state);
        if (!completed) {
            scheduleCompletion(state, txCount, speed);
        }
        return SimulationResponse.from(scenario, generated);
    }

    public SimulationResponse get(UUID simulationId) {
        return response(requireRun(simulationId));
    }

    public SimulationResponse pause(UUID simulationId) {
        RunState state = requireRun(simulationId);
        synchronized (state) {
            if ("RUNNING".equals(state.status)) {
                state.status = "PAUSED";
                cancelCompletion(state);
                persist(state);
            }
        }
        return response(state);
    }

    public SimulationResponse resume(UUID simulationId) {
        RunState state = requireRun(simulationId);
        synchronized (state) {
            if ("PAUSED".equals(state.status)) {
                state.status = "RUNNING";
                persist(state);
                scheduleCompletion(
                    state,
                    state.scenario.getTargetTransactionCount(),
                    state.scenario.getTxPerSecond().doubleValue()
                );
            }
        }
        return response(state);
    }

    public SimulationResponse stop(UUID simulationId) {
        RunState state = requireRun(simulationId);
        synchronized (state) {
            if ("RUNNING".equals(state.status) || "PAUSED".equals(state.status)) {
                state.status = "STOPPED";
                cancelCompletion(state);
                state.scenario.setCompletedAt(Instant.now());
                persist(state);
            }
        }
        return response(state);
    }

    private List<Account> createAccounts(SimulationScenario scenario, int accountCount) {
        String prefix = "SIM-" + scenario.getScenarioType().replace('_', '-')
            + "-" + scenario.getId().toString().substring(0, 8);
        List<Account> accounts = new ArrayList<>(accountCount);
        for (int index = 0; index < accountCount; index++) {
            String accountNumber = prefix + "-" + index;
            Account account = accountRepository.findByAccountNumber(accountNumber)
                .orElseGet(() -> createAccount(accountNumber));
            accounts.add(account);
        }
        return accounts;
    }

    private Account createAccount(String accountNumber) {
        Customer customer = new Customer();
        customer.setExternalRef("simulation-" + accountNumber);
        customer.setFullName("Simulation account " + accountNumber);
        customer.setCustomerType("SYNTHETIC");
        customer.setCountryCode("US");
        customer.setKycStatus("VERIFIED");
        customer.setRiskTier("MEDIUM");
        customer.setSynthetic(true);
        customer = customerRepository.save(customer);

        Account account = new Account();
        account.setCustomer(customer);
        account.setAccountNumber(accountNumber);
        account.setAccountType("WALLET");
        account.setCurrency("USD");
        account.setBalance(BigDecimal.ZERO);
        account.setStatus("ACTIVE");
        account.setRiskScore(new BigDecimal("50.00"));
        account.setRiskTier("MEDIUM");
        account.setSynthetic(true);
        account.setLastActivityAt(Instant.now());
        return accountRepository.save(account);
    }

    private int generateTransactions(
        SimulationScenario scenario,
        List<Account> accounts,
        int txCount,
        long seed,
        int suspiciousPct,
        Instant startedAt
    ) {
        SplittableRandom random = new SplittableRandom(seed);
        int generated = 0;
        for (int index = 0; index < txCount; index++) {
            int senderIndex = random.nextInt(accounts.size());
            Account sender = accounts.get(senderIndex);
            Account receiver = sender;
            if (accounts.size() > 1) {
                int receiverIndex;
                do {
                    receiverIndex = random.nextInt(accounts.size());
                } while (receiverIndex == senderIndex);
                receiver = accounts.get(receiverIndex);
            }

            boolean suspicious = random.nextInt(100) < suspiciousPct;
            BigDecimal amount = amountFor(scenario.getScenarioType(), suspicious, random);

            Transaction transaction = new Transaction();
            transaction.setIdempotencyKey("sim-" + scenario.getId() + "-" + index);
            transaction.setSenderAccount(sender);
            transaction.setReceiverAccount(receiver);
            transaction.setAmount(amount);
            transaction.setCurrency("USD");
            transaction.setTxType("TRANSFER");
            transaction.setChannel("SIMULATION");
            transaction.setStatus(suspicious ? "FLAGGED" : "COMPLETED");
            transaction.setTxTimestamp(startedAt.plusMillis(index));
            transaction.setRiskScore(suspicious ? new BigDecimal("90.00") : new BigDecimal("15.00"));
            transaction.setFlagged(suspicious);
            transaction.setSynthetic(true);
            transaction.setDatasetSource("SIMULATION");
            transaction.setScenario(scenario);
            transaction.setDescription(
                "Synthetic " + scenario.getScenarioType() + " transaction #" + index
            );
            Transaction savedTx = transactionRepository.save(transaction);
            if (detectionServiceProvider != null) {
                DetectionService detectionService = detectionServiceProvider.getIfAvailable();
                if (detectionService != null) {
                    detectionService.evaluateTransaction(savedTx);
                }
            }
            generated++;
        }
        return generated;
    }

    private BigDecimal amountFor(String scenarioType, boolean suspicious, SplittableRandom random) {
        int base;
        if ("STRUCTURING_LIKE".equals(scenarioType)) {
            base = 9_000 + random.nextInt(999);
        } else if ("RAPID_LAYERING".equals(scenarioType)) {
            base = 500 + random.nextInt(4_500);
        } else if (suspicious) {
            base = 80_000 + random.nextInt(20_000);
        } else {
            base = 100 + random.nextInt(50_000);
        }
        return BigDecimal.valueOf(base).setScale(2, RoundingMode.HALF_UP);
    }

    private void scheduleCompletion(RunState state, int txCount, double speed) {
        long delayMs = Math.max(2_000L, (long) ((txCount / Math.max(speed, 0.1)) * 1_000L));
        state.completion = scheduler.schedule(
            () -> completeIfRunning(state),
            delayMs,
            TimeUnit.MILLISECONDS
        );
    }

    private void completeIfRunning(RunState state) {
        synchronized (state) {
            if (!"RUNNING".equals(state.status)) {
                return;
            }
            state.status = "COMPLETED";
            state.scenario.setCompletedAt(Instant.now());
            persist(state);
            publishSimulationEvent(state);
        }
    }

    private void cancelCompletion(RunState state) {
        if (state.completion != null) {
            state.completion.cancel(false);
            state.completion = null;
        }
    }

    private void persist(RunState state) {
        state.scenario.setStatus(state.status);
        state.scenario = scenarioRepository.save(state.scenario);
    }

    private void publishSimulationEvent(RunState state) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("simulationId", state.scenario.getId().toString());
        payload.put("scenario", state.scenario.getScenarioType());
        payload.put("status", state.status);
        payload.put("generatedCount", state.scenario.getGeneratedCount());
        eventStreamService.publishLocal(StreamEvent.of(
            "simulation." + state.status.toLowerCase(Locale.ROOT),
            "SIMULATION",
            state.scenario.getId().toString(),
            "info",
            payload
        ));
    }

    private RunState requireRun(UUID simulationId) {
        RunState state = runs.get(simulationId);
        if (state != null) {
            return state;
        }
        SimulationScenario scenario = scenarioRepository.findById(simulationId)
            .orElseThrow(() -> new ApiNotFoundException("Simulation not found."));
        RunState loaded = new RunState(scenario);
        runs.put(simulationId, loaded);
        return loaded;
    }

    private SimulationResponse response(RunState state) {
        return SimulationResponse.from(state.scenario, state.scenario.getGeneratedCount());
    }

    private static String normalizeScenario(String raw) {
        String value = raw == null || raw.isBlank() ? "normal" : raw.trim().toLowerCase(Locale.ROOT);
        if (!SCENARIOS.contains(value)) {
            throw new ApiBadRequestException("Unsupported simulation scenario: " + raw);
        }
        return value;
    }

    private static int clamp(Integer value, int min, int max, int fallback) {
        int resolved = value == null ? fallback : value;
        return Math.max(min, Math.min(max, resolved));
    }

    private static final class RunState {
        private SimulationScenario scenario;
        private volatile String status;
        private ScheduledFuture<?> completion;

        private RunState(SimulationScenario scenario) {
            this.scenario = scenario;
            this.status = scenario.getStatus();
        }
    }
}
