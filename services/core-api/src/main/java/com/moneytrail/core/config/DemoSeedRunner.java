package com.moneytrail.core.config;

import com.moneytrail.core.domain.Account;
import com.moneytrail.core.domain.Customer;
import com.moneytrail.core.domain.DetectionResult;
import com.moneytrail.core.domain.FraudAlert;
import com.moneytrail.core.domain.Investigation;
import com.moneytrail.core.domain.InvestigationAccount;
import com.moneytrail.core.domain.InvestigationEvent;
import com.moneytrail.core.domain.InvestigationNote;
import com.moneytrail.core.domain.InvestigationTransaction;
import com.moneytrail.core.domain.ModelVersion;
import com.moneytrail.core.domain.Role;
import com.moneytrail.core.domain.RoleName;
import com.moneytrail.core.domain.SimulationScenario;
import com.moneytrail.core.domain.Transaction;
import com.moneytrail.core.domain.User;
import com.moneytrail.core.repository.AccountRepository;
import com.moneytrail.core.repository.CustomerRepository;
import com.moneytrail.core.repository.DetectionResultRepository;
import com.moneytrail.core.repository.FraudAlertRepository;
import com.moneytrail.core.repository.InvestigationAccountRepository;
import com.moneytrail.core.repository.InvestigationEventRepository;
import com.moneytrail.core.repository.InvestigationNoteRepository;
import com.moneytrail.core.repository.InvestigationRepository;
import com.moneytrail.core.repository.InvestigationTransactionRepository;
import com.moneytrail.core.repository.ModelVersionRepository;
import com.moneytrail.core.repository.RoleRepository;
import com.moneytrail.core.repository.SimulationScenarioRepository;
import com.moneytrail.core.repository.TransactionRepository;
import com.moneytrail.core.repository.UserRepository;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.core.env.Environment;
import org.springframework.core.env.Profiles;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

@Component
@ConditionalOnProperty(name = "app.seed.demo-users", havingValue = "true")
public class DemoSeedRunner implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(DemoSeedRunner.class);
    private static final String SCENARIO_NAME = "Synthetic Layering & Circular Demo";
    private static final String CASE_NUMBER = "CASE-SYNTH-0001";

    private final Environment environment;
    private final SeedProperties seedProperties;
    private final PasswordEncoder passwordEncoder;
    private final RoleRepository roleRepository;
    private final UserRepository userRepository;
    private final CustomerRepository customerRepository;
    private final AccountRepository accountRepository;
    private final SimulationScenarioRepository simulationScenarioRepository;
    private final TransactionRepository transactionRepository;
    private final ModelVersionRepository modelVersionRepository;
    private final DetectionResultRepository detectionResultRepository;
    private final FraudAlertRepository fraudAlertRepository;
    private final InvestigationRepository investigationRepository;
    private final InvestigationAccountRepository investigationAccountRepository;
    private final InvestigationTransactionRepository investigationTransactionRepository;
    private final InvestigationNoteRepository investigationNoteRepository;
    private final InvestigationEventRepository investigationEventRepository;

    public DemoSeedRunner(
        Environment environment,
        SeedProperties seedProperties,
        PasswordEncoder passwordEncoder,
        RoleRepository roleRepository,
        UserRepository userRepository,
        CustomerRepository customerRepository,
        AccountRepository accountRepository,
        SimulationScenarioRepository simulationScenarioRepository,
        TransactionRepository transactionRepository,
        ModelVersionRepository modelVersionRepository,
        DetectionResultRepository detectionResultRepository,
        FraudAlertRepository fraudAlertRepository,
        InvestigationRepository investigationRepository,
        InvestigationAccountRepository investigationAccountRepository,
        InvestigationTransactionRepository investigationTransactionRepository,
        InvestigationNoteRepository investigationNoteRepository,
        InvestigationEventRepository investigationEventRepository
    ) {
        this.environment = environment;
        this.seedProperties = seedProperties;
        this.passwordEncoder = passwordEncoder;
        this.roleRepository = roleRepository;
        this.userRepository = userRepository;
        this.customerRepository = customerRepository;
        this.accountRepository = accountRepository;
        this.simulationScenarioRepository = simulationScenarioRepository;
        this.transactionRepository = transactionRepository;
        this.modelVersionRepository = modelVersionRepository;
        this.detectionResultRepository = detectionResultRepository;
        this.fraudAlertRepository = fraudAlertRepository;
        this.investigationRepository = investigationRepository;
        this.investigationAccountRepository = investigationAccountRepository;
        this.investigationTransactionRepository = investigationTransactionRepository;
        this.investigationNoteRepository = investigationNoteRepository;
        this.investigationEventRepository = investigationEventRepository;
    }

    @Override
    @Transactional
    public void run(ApplicationArguments args) {
        if (environment.acceptsProfiles(Profiles.of("prod", "production"))) {
            log.warn("[SEED GUARD] Skipping demo user & synthetic dataset seeding under production profile.");
            return;
        }

        User admin = ensureUser("admin", "admin@moneytrail.local", "Demo Administrator", RoleName.ADMIN, seedProperties.adminPassword());
        User investigator = ensureUser("investigator", "investigator@moneytrail.local", "Demo Financial Investigator", RoleName.INVESTIGATOR, seedProperties.investigatorPassword());
        ensureUser("analyst", "analyst@moneytrail.local", "Demo Analyst", RoleName.ANALYST, seedProperties.analystPassword());

        seedSyntheticDemoDataset(admin, investigator);
    }

    private User ensureUser(String username, String email, String fullName, RoleName roleName, String rawPassword) {
        return userRepository.findByUsernameIgnoreCase(username).orElseGet(() -> {
            Role role = roleRepository.findByName(roleName)
                .orElseThrow(() -> new IllegalStateException("Missing seeded role: " + roleName));
            User user = new User();
            user.setUsername(username);
            user.setEmail(email);
            user.setFullName(fullName);
            user.setPasswordHash(passwordEncoder.encode(rawPassword));
            user.setRole(role);
            user.setActive(true);
            user.setSynthetic(true);
            User saved = userRepository.save(user);
            log.info("[NON-PROD SEED] Provisioned demo user '{}' with role '{}'.", username, roleName.name());
            return saved;
        });
    }

    private void seedSyntheticDemoDataset(User admin, User investigator) {
        SimulationScenario scenario = simulationScenarioRepository.findByNameAndIsSyntheticTrue(SCENARIO_NAME)
            .orElseGet(() -> {
                SimulationScenario s = new SimulationScenario();
                s.setName(SCENARIO_NAME);
                s.setScenarioType("RAPID_LAYERING");
                s.setStatus("COMPLETED");
                s.setSeed(202611L);
                s.setTargetAccountCount(6);
                s.setTargetTransactionCount(10);
                s.setGeneratedCount(10);
                s.setSuspiciousRatio(new BigDecimal("0.6000"));
                s.setTxPerSecond(new BigDecimal("25.00"));
                s.setConfig(Map.of("originator", "SYNTH-ACC-001", "pattern", "layering_plus_cycle"));
                s.setSynthetic(true);
                s.setCreatedBy(admin);
                s.setStartedAt(Instant.now().minus(2, ChronoUnit.HOURS));
                s.setCompletedAt(Instant.now().minus(1, ChronoUnit.HOURS));
                return simulationScenarioRepository.save(s);
            });

        Account acc1 = ensureAccount("SYNTH-CUST-001", "Synthetic Originator Alpha", "HIGH", "SYNTH-ACC-001", "BUSINESS", "82.50", "HIGH", "95000.0000");
        Account acc2 = ensureAccount("SYNTH-CUST-002", "Synthetic Intermediary Node B", "CRITICAL", "SYNTH-ACC-002", "INTERMEDIARY", "91.20", "CRITICAL", "14200.0000");
        Account acc3 = ensureAccount("SYNTH-CUST-003", "Synthetic Intermediary Node C", "HIGH", "SYNTH-ACC-003", "INTERMEDIARY", "78.40", "HIGH", "8900.0000");
        Account acc4 = ensureAccount("SYNTH-CUST-004", "Synthetic Beneficiary Node D", "CRITICAL", "SYNTH-ACC-004", "WALLET", "88.00", "CRITICAL", "31500.0000");
        Account acc5 = ensureAccount("SYNTH-CUST-005", "Synthetic Exit Wallet E", "MEDIUM", "SYNTH-ACC-005", "WALLET", "54.00", "MEDIUM", "24000.0000");
        Account acc6 = ensureAccount("SYNTH-CUST-006", "Synthetic Collector F", "LOW", "SYNTH-ACC-006", "CHECKING", "28.50", "LOW", "19150.0000");

        Instant base = Instant.now().minus(90, ChronoUnit.MINUTES);
        Transaction tx1 = ensureTx("synth-demo-tx-001", acc1, acc2, "48000.0000", "WIRE", "SIMULATION", "FLAGGED", base, "84.00", true, scenario, "Synthetic multi-hop origin transfer");
        Transaction tx2 = ensureTx("synth-demo-tx-002", acc2, acc3, "45500.0000", "TRANSFER", "SIMULATION", "FLAGGED", base.plus(4, ChronoUnit.MINUTES), "86.50", true, scenario, "Synthetic rapid pass-through hop 2");
        Transaction tx3 = ensureTx("synth-demo-tx-003", acc3, acc4, "42000.0000", "TRANSFER", "SIMULATION", "FLAGGED", base.plus(8, ChronoUnit.MINUTES), "89.00", true, scenario, "Synthetic rapid pass-through hop 3");
        Transaction tx4 = ensureTx("synth-demo-tx-004", acc4, acc5, "24000.0000", "ACH", "SIMULATION", "COMPLETED", base.plus(14, ChronoUnit.MINUTES), "61.00", false, scenario, "Synthetic terminal disbursement");
        Transaction tx5 = ensureTx("synth-demo-tx-005", acc4, acc2, "16500.0000", "TRANSFER", "SIMULATION", "FLAGGED", base.plus(19, ChronoUnit.MINUTES), "93.20", true, scenario, "Synthetic circular return leg");
        Transaction tx6 = ensureTx("synth-demo-tx-006", acc1, acc6, "9400.0000", "TRANSFER", "SIMULATION", "FLAGGED", base.plus(25, ChronoUnit.MINUTES), "74.00", true, scenario, "Synthetic split transfer leg A");
        Transaction tx7 = ensureTx("synth-demo-tx-007", acc1, acc6, "9750.0000", "TRANSFER", "SIMULATION", "FLAGGED", base.plus(31, ChronoUnit.MINUTES), "76.50", true, scenario, "Synthetic split transfer leg B");
        ensureTx("synth-demo-tx-008", acc2, acc5, "3800.0000", "PAYMENT", "SIMULATION", "COMPLETED", base.plus(38, ChronoUnit.MINUTES), "32.00", false, scenario, "Synthetic secondary clearing");
        ensureTx("synth-demo-tx-009", acc5, acc6, "2100.0000", "TRANSFER", "SIMULATION", "COMPLETED", base.plus(45, ChronoUnit.MINUTES), "22.00", false, scenario, "Synthetic baseline settlement");
        ensureTx("synth-demo-tx-010", acc6, acc3, "1450.0000", "DEBIT", "SIMULATION", "COMPLETED", base.plus(52, ChronoUnit.MINUTES), "18.50", false, scenario, "Synthetic fee settlement");

        ModelVersion baseline = modelVersionRepository.findByVersionTag("v1.0.0-rules").orElse(null);

        if (detectionResultRepository.countByIsSyntheticTrue() == 0) {
            DetectionResult dr1 = new DetectionResult();
            dr1.setTransaction(tx5);
            dr1.setAccount(acc4);
            dr1.setModelVersion(baseline);
            dr1.setRiskScore(new BigDecimal("93.20"));
            dr1.setSeverity("CRITICAL");
            dr1.setRuleScore(new BigDecimal("88.00"));
            dr1.setAnomalyScore(new BigDecimal("81.00"));
            dr1.setMlProbability(new BigDecimal("0.91500"));
            dr1.setGraphScore(new BigDecimal("94.00"));
            dr1.setTriggeredRules(List.of("RULE_CIRCULAR_TRANSFER", "RULE_RAPID_FUND_MOVEMENT"));
            dr1.setSupportingEvidence(Map.of(
                "cyclePath", List.of("SYNTH-ACC-002", "SYNTH-ACC-003", "SYNTH-ACC-004", "SYNTH-ACC-002"),
                "note", "Synthetic model risk indicator — does not establish actual criminal conduct."
            ));
            dr1.setLatencyMs(14);
            dr1.setSynthetic(true);
            DetectionResult savedDr1 = detectionResultRepository.save(dr1);

            DetectionResult dr2 = new DetectionResult();
            dr2.setTransaction(tx7);
            dr2.setAccount(acc1);
            dr2.setModelVersion(baseline);
            dr2.setRiskScore(new BigDecimal("76.50"));
            dr2.setSeverity("HIGH");
            dr2.setRuleScore(new BigDecimal("74.00"));
            dr2.setAnomalyScore(new BigDecimal("68.00"));
            dr2.setMlProbability(new BigDecimal("0.74200"));
            dr2.setGraphScore(new BigDecimal("71.00"));
            dr2.setTriggeredRules(List.of("RULE_STRUCTURING_PATTERN"));
            dr2.setSupportingEvidence(Map.of(
                "splitAmounts", List.of(9400.00, 9750.00),
                "note", "Synthetic model risk indicator — does not establish actual criminal conduct."
            ));
            dr2.setLatencyMs(11);
            dr2.setSynthetic(true);
            DetectionResult savedDr2 = detectionResultRepository.save(dr2);

            DetectionResult dr3 = new DetectionResult();
            dr3.setTransaction(tx2);
            dr3.setAccount(acc2);
            dr3.setModelVersion(baseline);
            dr3.setRiskScore(new BigDecimal("86.50"));
            dr3.setSeverity("HIGH");
            dr3.setRuleScore(new BigDecimal("82.00"));
            dr3.setAnomalyScore(new BigDecimal("77.00"));
            dr3.setMlProbability(new BigDecimal("0.83100"));
            dr3.setGraphScore(new BigDecimal("85.00"));
            dr3.setTriggeredRules(List.of("RULE_UNUSUAL_INTERMEDIARY", "RULE_RAPID_FUND_MOVEMENT"));
            dr3.setSupportingEvidence(Map.of(
                "holdMinutes", 4,
                "note", "Synthetic model risk indicator — does not establish actual criminal conduct."
            ));
            dr3.setLatencyMs(12);
            dr3.setSynthetic(true);
            detectionResultRepository.save(dr3);

            FraudAlert alert1 = new FraudAlert();
            alert1.setDetectionResult(savedDr1);
            alert1.setAccount(acc4);
            alert1.setTransaction(tx5);
            alert1.setTitle("Synthetic Circular Transfer Indicator on SYNTH-ACC-004");
            alert1.setSummary("Synthetic model risk indicator — multi-hop circular leg detected between SYNTH-ACC-002 and SYNTH-ACC-004 (does not establish actual criminal conduct).");
            alert1.setSeverity("CRITICAL");
            alert1.setRiskScore(new BigDecimal("93.20"));
            alert1.setStatus("OPEN");
            alert1.setSynthetic(true);
            fraudAlertRepository.save(alert1);

            FraudAlert alert2 = new FraudAlert();
            alert2.setDetectionResult(savedDr2);
            alert2.setAccount(acc1);
            alert2.setTransaction(tx7);
            alert2.setTitle("Synthetic Structuring-Like Split Indicator on SYNTH-ACC-001");
            alert2.setSummary("Synthetic model risk indicator — repeated sub-threshold transfers observed within 24h window (does not establish actual criminal conduct).");
            alert2.setSeverity("HIGH");
            alert2.setRiskScore(new BigDecimal("76.50"));
            alert2.setStatus("IN_INVESTIGATION");
            alert2.setSynthetic(true);
            alert2.setAcknowledgedBy(investigator);
            alert2.setAcknowledgedAt(Instant.now().minus(30, ChronoUnit.MINUTES));
            fraudAlertRepository.save(alert2);
        }

        if (investigationRepository.findByCaseNumber(CASE_NUMBER).isEmpty()) {
            Investigation inv = new Investigation();
            inv.setCaseNumber(CASE_NUMBER);
            inv.setTitle("Synthetic Layering & Circular Flow Review");
            inv.setDescription("Demonstration case examining synthetic multi-hop pass-through and circular transfers.");
            inv.setStatus("UNDER_REVIEW");
            inv.setPriority("HIGH");
            inv.setAssignedTo(investigator);
            inv.setCreatedBy(admin);
            inv.setFindings("Preliminary synthetic indicator summary: rapid pass-through across SYNTH-ACC-002/003/004.");
            inv.setSynthetic(true);
            Investigation savedInv = investigationRepository.save(inv);

            InvestigationAccount ia = new InvestigationAccount();
            ia.setInvestigation(savedInv);
            ia.setAccount(acc2);
            ia.setRoleInCase("INTERMEDIARY");
            ia.setAddedBy(investigator);
            ia.setNotes("Synthetic intermediary account in layering demo.");
            investigationAccountRepository.save(ia);

            InvestigationTransaction it = new InvestigationTransaction();
            it.setInvestigation(savedInv);
            it.setTransaction(tx5);
            it.setAddedBy(investigator);
            it.setEvidenceTag("CIRCULAR_LEG");
            it.setNotes("Synthetic circular leg linked for trace demonstration.");
            investigationTransactionRepository.save(it);

            InvestigationNote note = new InvestigationNote();
            note.setInvestigation(savedInv);
            note.setAuthor(investigator);
            note.setNoteType("EVIDENCE_SUMMARY");
            note.setContent("Synthetic demonstration note: all entities and scores are simulated test artifacts.");
            investigationNoteRepository.save(note);

            InvestigationEvent event = new InvestigationEvent();
            event.setInvestigation(savedInv);
            event.setActor(investigator);
            event.setEventType("CASE_STATUS_CHANGED");
            event.setPayload(Map.of("from", "OPEN", "to", "UNDER_REVIEW", "isSynthetic", true));
            investigationEventRepository.save(event);
        }
    }

    private Account ensureAccount(
        String customerRef,
        String customerName,
        String customerRiskTier,
        String accountNumber,
        String accountType,
        String riskScore,
        String riskTier,
        String balance
    ) {
        return accountRepository.findByAccountNumber(accountNumber).orElseGet(() -> {
            Customer customer = customerRepository.findByExternalRef(customerRef).orElseGet(() -> {
                Customer c = new Customer();
                c.setExternalRef(customerRef);
                c.setFullName(customerName);
                c.setCustomerType("SYNTHETIC");
                c.setCountryCode("US");
                c.setKycStatus("VERIFIED");
                c.setRiskTier(customerRiskTier);
                c.setSynthetic(true);
                return customerRepository.save(c);
            });
            Account acc = new Account();
            acc.setCustomer(customer);
            acc.setAccountNumber(accountNumber);
            acc.setAccountType(accountType);
            acc.setCurrency("USD");
            acc.setBalance(new BigDecimal(balance));
            acc.setStatus("ACTIVE");
            acc.setRiskScore(new BigDecimal(riskScore));
            acc.setRiskTier(riskTier);
            acc.setSynthetic(true);
            acc.setLastActivityAt(Instant.now().minus(15, ChronoUnit.MINUTES));
            return accountRepository.save(acc);
        });
    }

    private Transaction ensureTx(
        String idempotencyKey,
        Account sender,
        Account receiver,
        String amount,
        String txType,
        String channel,
        String status,
        Instant txTimestamp,
        String riskScore,
        boolean isFlagged,
        SimulationScenario scenario,
        String description
    ) {
        return transactionRepository.findByIdempotencyKey(idempotencyKey).orElseGet(() -> {
            Transaction tx = new Transaction();
            tx.setIdempotencyKey(idempotencyKey);
            tx.setSenderAccount(sender);
            tx.setReceiverAccount(receiver);
            tx.setAmount(new BigDecimal(amount));
            tx.setCurrency("USD");
            tx.setTxType(txType);
            tx.setChannel(channel);
            tx.setStatus(status);
            tx.setTxTimestamp(txTimestamp);
            tx.setRiskScore(new BigDecimal(riskScore));
            tx.setFlagged(isFlagged);
            tx.setSynthetic(true);
            tx.setDatasetSource("SYNTHETIC_DEMO");
            tx.setScenario(scenario);
            tx.setDescription(description);
            return transactionRepository.save(tx);
        });
    }
}
