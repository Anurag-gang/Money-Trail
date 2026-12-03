package com.moneytrail.core.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;

import com.moneytrail.core.domain.Account;
import com.moneytrail.core.domain.Customer;
import com.moneytrail.core.domain.Transaction;
import com.moneytrail.core.repository.AccountRepository;
import com.moneytrail.core.repository.CustomerRepository;
import com.moneytrail.core.repository.SimulationScenarioRepository;
import com.moneytrail.core.repository.TransactionRepository;
import com.moneytrail.core.web.dto.TransactionImportResult;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

/**
 * Guards the committed dataset fixtures under {@code data/fixtures} so the
 * importer, the Python fetch script and the documented manifest stay in sync.
 */
@ExtendWith(MockitoExtension.class)
class DatasetFixtureTest {

    private static final Path FIXTURES = locateFixtures();

    @Mock
    private TransactionRepository transactionRepository;

    @Mock
    private AccountRepository accountRepository;

    @Mock
    private CustomerRepository customerRepository;

    @Mock
    private SimulationScenarioRepository simulationScenarioRepository;

    @Mock
    private com.moneytrail.core.stream.EventStreamService eventStreamService;

    private TransactionService transactionService;

    @BeforeEach
    void setUp() {
        transactionService = new TransactionService(
            transactionRepository,
            accountRepository,
            customerRepository,
            simulationScenarioRepository,
            eventStreamService
        );
        org.mockito.Mockito.lenient()
            .when(accountRepository.save(any(Account.class)))
            .thenAnswer(invocation -> invocation.getArgument(0));
        org.mockito.Mockito.lenient()
            .when(customerRepository.save(any(Customer.class)))
            .thenAnswer(invocation -> invocation.getArgument(0));
        org.mockito.Mockito.lenient()
            .when(transactionRepository.findByIdempotencyKey(any()))
            .thenReturn(Optional.empty());
    }

    @Test
    void paySimFixtureImportsAndFlagsFraudRows() throws IOException {
        List<Transaction> saved = captureSaved();

        TransactionImportResult result;
        try (InputStream stream = Files.newInputStream(FIXTURES.resolve("paysim_sample.csv"))) {
            result = transactionService.importDataset(DatasetFormat.PAYSIM, stream);
        }

        assertThat(result.failed()).isZero();
        assertThat(result.imported()).isPositive();
        assertThat(saved).isNotEmpty();
        assertThat(saved)
            .anySatisfy(tx -> {
                assertThat(tx.getStatus()).isEqualTo("FLAGGED");
                assertThat(tx.getRiskScore()).isNotNull();
                assertThat(tx.getDatasetSource()).isEqualTo("PAYSIM");
            });
        assertThat(saved).allSatisfy(tx -> {
            assertThat(tx.getSenderAccount().getAccountNumber()).startsWith("PAYSIM-");
            assertThat(tx.getReceiverAccount().getAccountNumber()).startsWith("PAYSIM-");
        });
    }

    @Test
    void amlSimFixtureSkipsSelfTransfersAndFlagsAlertedAccounts() throws IOException {
        List<Transaction> saved = captureSaved();

        TransactionImportResult result;
        try (
            InputStream tx = Files.newInputStream(FIXTURES.resolve("amlsim_sample.csv"));
            InputStream alerts = Files.newInputStream(FIXTURES.resolve("amlsim_alerts_sample.csv"))
        ) {
            result = transactionService.importDataset(DatasetFormat.AMLSIM, tx, alerts);
        }

        assertThat(result.failed()).isZero();
        assertThat(result.imported()).isPositive();
        // The fixture contains one self-transfer (account 24 -> 24).
        assertThat(result.skipped()).isGreaterThanOrEqualTo(1);
        assertThat(saved)
            .anySatisfy(tx -> assertThat(tx.getStatus()).isEqualTo("FLAGGED"))
            .allSatisfy(tx -> {
                assertThat(tx.getDatasetSource()).isEqualTo("IBM_AMLSIM");
                assertThat(tx.getSenderAccount().getAccountNumber())
                    .isNotEqualTo(tx.getReceiverAccount().getAccountNumber());
            });
    }

    @Test
    void manifestMatchesCommittedFixtures() throws IOException {
        Path manifestPath = FIXTURES.resolve("manifest.json");
        assertThat(manifestPath).exists();

        JsonNode manifest = new ObjectMapper().readTree(manifestPath.toFile());
        assertThat(manifest.size()).isEqualTo(3);

        manifest.fields().forEachRemaining(entry -> {
            String datasetKey = entry.getKey();
            String expected = entry.getValue().asText();
            Path fixture = FIXTURES.resolve(fixtureFor(datasetKey));
            try {
                assertThat(sha256(fixture))
                    .as("checksum for %s (%s)", datasetKey, fixture.getFileName())
                    .isEqualTo(expected);
            } catch (Exception ex) {
                throw new AssertionError("Unable to hash fixture " + fixture, ex);
            }
        });
    }

    private List<Transaction> captureSaved() {
        List<Transaction> saved = new ArrayList<>();
        when(transactionRepository.save(any(Transaction.class))).thenAnswer(invocation -> {
            saved.add(invocation.getArgument(0));
            return invocation.getArgument(0);
        });
        return saved;
    }

    private static String fixtureFor(String datasetKey) {
        return switch (datasetKey) {
            case "paysim" -> "paysim_sample.csv";
            case "amlsim" -> "amlsim_sample.csv";
            case "amlsim-alerts" -> "amlsim_alerts_sample.csv";
            default -> throw new IllegalArgumentException("Unexpected dataset key " + datasetKey);
        };
    }

    private static String sha256(Path path) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        try (InputStream stream = Files.newInputStream(path)) {
            byte[] buffer = new byte[8192];
            int read;
            while ((read = stream.read(buffer)) != -1) {
                digest.update(buffer, 0, read);
            }
        }
        return HexFormat.of().formatHex(digest.digest());
    }

    private static Path locateFixtures() {
        String override = System.getProperty("moneytrail.fixtures");
        if (override != null && !override.isBlank()) {
            return Path.of(override).toAbsolutePath().normalize();
        }
        List<Path> candidates = List.of(
            Path.of("..", "..", "data", "fixtures"),
            Path.of("data", "fixtures"),
            Path.of("..", "data", "fixtures")
        );
        for (Path candidate : candidates) {
            Path resolved = candidate.toAbsolutePath().normalize();
            if (Files.isDirectory(resolved)) {
                return resolved;
            }
        }
        throw new IllegalStateException(
            "Could not locate data/fixtures. Set -Dmoneytrail.fixtures=<path> to override."
        );
    }
}
