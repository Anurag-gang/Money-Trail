package com.moneytrail.core.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.moneytrail.core.domain.Account;
import com.moneytrail.core.domain.Customer;
import com.moneytrail.core.domain.Transaction;
import com.moneytrail.core.repository.AccountRepository;
import com.moneytrail.core.repository.CustomerRepository;
import com.moneytrail.core.repository.TransactionFilter;
import com.moneytrail.core.repository.SimulationScenarioRepository;
import com.moneytrail.core.repository.TransactionRepository;
import com.moneytrail.core.web.dto.PageResponse;
import com.moneytrail.core.web.dto.TransactionImportResult;
import com.moneytrail.core.web.dto.TransactionResponse;
import com.moneytrail.core.web.exception.ApiNotFoundException;
import java.io.ByteArrayInputStream;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.domain.Specification;

@ExtendWith(MockitoExtension.class)
class TransactionServiceTest {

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
    }

    @Test
    void listsTransactionsUsingPagingEnvelope() {
        Transaction tx = transaction(account("SENDER-1"), account("RECEIVER-1"));
        when(transactionRepository.findAll(
            org.mockito.ArgumentMatchers.<Specification<Transaction>>any(),
            any(Pageable.class)
        )).thenReturn(new PageImpl<>(List.of(tx), PageRequest.of(0, 25), 1));

        PageResponse<TransactionResponse> page = transactionService.list(
            TransactionFilter.empty(), 0, 25, "txTimestamp", "desc"
        );

        assertThat(page.content()).hasSize(1);
        assertThat(page.content().get(0).senderAccountNumber()).isEqualTo("SENDER-1");
        assertThat(page.totalElements()).isEqualTo(1);
        assertThat(page.first()).isTrue();
        assertThat(page.last()).isTrue();
    }

    @Test
    void clampsOversizedPageRequests() {
        when(transactionRepository.findAll(
            org.mockito.ArgumentMatchers.<Specification<Transaction>>any(),
            any(Pageable.class)
        )).thenReturn(new PageImpl<>(List.of(), PageRequest.of(0, 200), 0));

        transactionService.list(TransactionFilter.empty(), -5, 10_000, "bogus", "sideways");

        ArgumentCaptor<Pageable> captor = ArgumentCaptor.forClass(Pageable.class);
        verify(transactionRepository).findAll(
            org.mockito.ArgumentMatchers.<Specification<Transaction>>any(),
            captor.capture()
        );
        assertThat(captor.getValue().getPageNumber()).isZero();
        assertThat(captor.getValue().getPageSize()).isEqualTo(200);
        assertThat(captor.getValue().getSort().getOrderFor("txTimestamp")).isNotNull();
    }

    @Test
    void getThrowsNotFoundForUnknownId() {
        UUID id = UUID.randomUUID();
        when(transactionRepository.findById(id)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> transactionService.get(id))
            .isInstanceOf(ApiNotFoundException.class)
            .hasMessageContaining("Transaction not found");
    }

    @Test
    void exportCsvNeutralisesFormulaInjection() {
        Transaction tx = transaction(account("SENDER-1"), account("RECEIVER-1"));
        tx.setDescription("=HYPERLINK(\"http://evil\",\"click\")");
        when(transactionRepository.findAll(
            org.mockito.ArgumentMatchers.<Specification<Transaction>>any(),
            any(Pageable.class)
        )).thenReturn(new PageImpl<>(List.of(tx)));

        String csv = transactionService.exportCsv(TransactionFilter.empty(), "txTimestamp", "desc");

        assertThat(csv).startsWith("id,idempotencyKey,senderAccountNumber");
        assertThat(csv).contains("'=HYPERLINK");
        assertThat(csv).doesNotContain("\n=HYPERLINK");
    }

    @Test
    void importsValidCsvRow() {
        Account sender = account("SENDER-1");
        Account receiver = account("RECEIVER-1");
        when(accountRepository.findByAccountNumber("SENDER-1")).thenReturn(Optional.of(sender));
        when(accountRepository.findByAccountNumber("RECEIVER-1")).thenReturn(Optional.of(receiver));
        when(transactionRepository.findByIdempotencyKey("key-1")).thenReturn(Optional.empty());
        when(transactionRepository.save(any(Transaction.class)))
            .thenAnswer(invocation -> invocation.getArgument(0));

        String csv = """
            senderAccountNumber,receiverAccountNumber,amount,currency,idempotencyKey,description
            SENDER-1,RECEIVER-1,250.00,usd,key-1,Invoice payment
            """;

        TransactionImportResult result = transactionService.importCsv(stream(csv));

        assertThat(result.imported()).isEqualTo(1);
        assertThat(result.failed()).isZero();
        ArgumentCaptor<Transaction> captor = ArgumentCaptor.forClass(Transaction.class);
        verify(transactionRepository).save(captor.capture());
        assertThat(captor.getValue().getCurrency()).isEqualTo("USD");
        assertThat(captor.getValue().getChannel()).isEqualTo("CSV_IMPORT");
    }

    @Test
    void skipsDuplicateCsvRowsByImportedIdempotencyKey() {
        Account sender = account("SENDER-1");
        Account receiver = account("RECEIVER-1");
        when(accountRepository.findByAccountNumber("SENDER-1")).thenReturn(Optional.of(sender));
        when(accountRepository.findByAccountNumber("RECEIVER-1")).thenReturn(Optional.of(receiver));
        when(transactionRepository.findByIdempotencyKey("key-1"))
            .thenReturn(Optional.of(transaction(sender, receiver)));

        String csv = """
            senderAccountNumber,receiverAccountNumber,amount,idempotencyKey
            SENDER-1,RECEIVER-1,250.00,key-1
            """;

        TransactionImportResult result = transactionService.importCsv(stream(csv));

        assertThat(result.imported()).isZero();
        assertThat(result.skipped()).isEqualTo(1);
        verify(transactionRepository, never()).save(any(Transaction.class));
    }

    @Test
    void reportsUnknownAccountWithoutAbortingWholeFile() {
        when(accountRepository.findByAccountNumber("MISSING")).thenReturn(Optional.empty());

        String csv = """
            senderAccountNumber,receiverAccountNumber,amount
            MISSING,RECEIVER-1,10.00
            """;

        TransactionImportResult result = transactionService.importCsv(stream(csv));

        assertThat(result.imported()).isZero();
        assertThat(result.failed()).isEqualTo(1);
        assertThat(result.errors()).singleElement().asString().contains("Unknown sender account MISSING");
    }

    @Test
    void importsPaySimRowsAndFlagsFraud() {
        when(accountRepository.findByAccountNumber(anyString())).thenReturn(Optional.empty());
        when(accountRepository.save(any(Account.class))).thenAnswer(invocation -> invocation.getArgument(0));
        when(customerRepository.save(any(Customer.class))).thenAnswer(invocation -> invocation.getArgument(0));
        when(transactionRepository.findByIdempotencyKey(anyString())).thenReturn(Optional.empty());
        when(transactionRepository.save(any(Transaction.class)))
            .thenAnswer(invocation -> invocation.getArgument(0));

        String csv = """
            step,type,amount,nameOrig,nameDest,isFraud
            1,TRANSFER,9839.64,C1231006815,C1666544295,0
            2,CASH_OUT,181.00,C840083671,C38997010,1
            """;

        TransactionImportResult result = transactionService.importDataset(DatasetFormat.PAYSIM, stream(csv));

        assertThat(result.imported()).isEqualTo(2);
        assertThat(result.failed()).isZero();
        ArgumentCaptor<Transaction> captor = ArgumentCaptor.forClass(Transaction.class);
        verify(transactionRepository, org.mockito.Mockito.times(2)).save(captor.capture());
        assertThat(captor.getAllValues())
            .allSatisfy(tx -> {
                assertThat(tx.getDatasetSource()).isEqualTo("PAYSIM");
                assertThat(tx.isSynthetic()).isTrue();
                assertThat(tx.getChannel()).isEqualTo("DATASET_IMPORT");
            })
            .anySatisfy(tx -> assertThat(tx.isFlagged()).isTrue());
    }

    @Test
    void importsAmlSimRowsAndUsesAlertAsFraudSignal() {
        when(accountRepository.findByAccountNumber(anyString())).thenReturn(Optional.empty());
        when(accountRepository.save(any(Account.class))).thenAnswer(invocation -> invocation.getArgument(0));
        when(customerRepository.save(any(Customer.class))).thenAnswer(invocation -> invocation.getArgument(0));
        when(transactionRepository.findByIdempotencyKey(anyString())).thenReturn(Optional.empty());
        when(transactionRepository.save(any(Transaction.class)))
            .thenAnswer(invocation -> invocation.getArgument(0));

        String csv = """
            senderAccountId,receiverAccountId,txAmount,txType,timestamp,alertId
            100,200,5000.00,WIRE,12,ALERT-9
            """;

        TransactionImportResult result = transactionService.importDataset(DatasetFormat.AMLSIM, stream(csv));

        assertThat(result.imported()).isEqualTo(1);
        ArgumentCaptor<Transaction> captor = ArgumentCaptor.forClass(Transaction.class);
        verify(transactionRepository).save(captor.capture());
        assertThat(captor.getValue().getDatasetSource()).isEqualTo("IBM_AMLSIM");
        assertThat(captor.getValue().isFlagged()).isTrue();
        assertThat(captor.getValue().getTxTimestamp())
            .isEqualTo(Instant.parse("2024-01-01T00:00:00Z").plusSeconds(12 * 3600));
    }

    @Test
    void rejectsDatasetWithoutRequiredColumns() {
        String csv = "foo,bar\n1,2\n";

        assertThatThrownBy(() -> transactionService.importDataset(DatasetFormat.PAYSIM, stream(csv)))
            .hasMessageContaining("Missing required CSV column");
    }

    private static Account account(String number) {
        Account account = new Account();
        account.setId(UUID.randomUUID());
        account.setAccountNumber(number);
        return account;
    }

    private static Transaction transaction(Account sender, Account receiver) {
        Transaction tx = new Transaction();
        tx.setId(UUID.randomUUID());
        tx.setIdempotencyKey("idem-" + UUID.randomUUID());
        tx.setSenderAccount(sender);
        tx.setReceiverAccount(receiver);
        tx.setAmount(new BigDecimal("100.00"));
        tx.setCurrency("USD");
        tx.setTxType("TRANSFER");
        tx.setChannel("API");
        tx.setStatus("COMPLETED");
        tx.setTxTimestamp(Instant.parse("2024-01-01T00:00:00Z"));
        tx.setRiskScore(new BigDecimal("10.00"));
        tx.setDescription("synthetic");
        return tx;
    }

    private static ByteArrayInputStream stream(String content) {
        return new ByteArrayInputStream(content.getBytes(StandardCharsets.UTF_8));
    }
}
