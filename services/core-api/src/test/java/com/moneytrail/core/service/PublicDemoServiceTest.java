package com.moneytrail.core.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;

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
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

@ExtendWith(MockitoExtension.class)
class PublicDemoServiceTest {

    @Mock
    private AccountRepository accountRepository;

    @Mock
    private TransactionRepository transactionRepository;

    @Mock
    private FraudAlertRepository fraudAlertRepository;

    @Mock
    private InvestigationRepository investigationRepository;

    @Mock
    private DetectionRuleRepository detectionRuleRepository;

    private PublicDemoService service;

    @BeforeEach
    void setUp() {
        service = new PublicDemoService(
            accountRepository,
            transactionRepository,
            fraudAlertRepository,
            investigationRepository,
            detectionRuleRepository
        );
    }

    @Test
    void demoTraceReturnsZeroedSyntheticPayloadWhenDatabaseEmpty() {
        when(accountRepository.findByIsSyntheticTrueOrderByAccountNumberAsc()).thenReturn(List.of());
        when(transactionRepository.findSyntheticWithAccountsOrderByTxTimestampAsc()).thenReturn(List.of());

        DemoTraceResponse trace = service.getDemoTrace();

        assertThat(trace.isSynthetic()).isTrue();
        assertThat(trace.disclaimer()).contains("do not establish actual criminal conduct");
        assertThat(trace.hopCount()).isZero();
        assertThat(trace.hasCircularPattern()).isFalse();
        assertThat(trace.grossVolume()).isEqualByComparingTo("0.00");
        assertThat(trace.uniqueTransactionSum()).isEqualByComparingTo("0.00");
        assertThat(trace.estimatedFundFlow()).isEqualByComparingTo("0.00");
    }

    @Test
    void demoTraceComputesCycleAndDistinguishesFlowMetrics() {
        Account a1 = account("SYNTH-ACC-001", "HIGH", "80.00");
        Account a2 = account("SYNTH-ACC-002", "CRITICAL", "90.00");
        Account a3 = account("SYNTH-ACC-003", "HIGH", "85.00");

        Transaction t1 = tx(a1, a2, "10000.00", Instant.now().minusSeconds(300));
        Transaction t2 = tx(a2, a3, "8000.00", Instant.now().minusSeconds(200));
        Transaction t3 = tx(a3, a2, "5000.00", Instant.now().minusSeconds(100));

        when(accountRepository.findByIsSyntheticTrueOrderByAccountNumberAsc()).thenReturn(List.of(a1, a2, a3));
        when(transactionRepository.findSyntheticWithAccountsOrderByTxTimestampAsc()).thenReturn(List.of(t1, t2, t3));

        DemoTraceResponse trace = service.getDemoTrace();

        assertThat(trace.isSynthetic()).isTrue();
        assertThat(trace.sourceAccountNumber()).isEqualTo("SYNTH-ACC-001");
        assertThat(trace.hasCircularPattern()).isTrue();
        assertThat(trace.hopCount()).isEqualTo(2);
        assertThat(trace.uniqueTransactionSum()).isEqualByComparingTo("23000.00");
        assertThat(trace.grossVolume()).isGreaterThanOrEqualTo(trace.uniqueTransactionSum());
        assertThat(trace.estimatedFundFlow()).isEqualByComparingTo("10000.00");
        assertThat(trace.nodes()).hasSize(3);
        assertThat(trace.edges()).hasSize(3);
    }

    @Test
    void demoMetricsReturnsEmptyRiskBucketsAsZero() {
        when(accountRepository.countByIsSyntheticTrue()).thenReturn(0L);
        when(accountRepository.countByIsSyntheticTrueAndRiskTierIn(List.of("HIGH", "CRITICAL"))).thenReturn(0L);
        when(transactionRepository.countByIsSyntheticTrue()).thenReturn(0L);
        when(transactionRepository.countByIsSyntheticTrueAndIsFlaggedTrue()).thenReturn(0L);
        when(transactionRepository.sumSyntheticVolume()).thenReturn(BigDecimal.ZERO);
        when(transactionRepository.avgSyntheticRiskScore()).thenReturn(BigDecimal.ZERO);
        when(fraudAlertRepository.countByIsSyntheticTrueAndStatusIn(List.of("OPEN", "ACKNOWLEDGED", "IN_INVESTIGATION")))
            .thenReturn(0L);
        when(investigationRepository.countByIsSyntheticTrueAndStatusNot("CLOSED")).thenReturn(0L);
        when(detectionRuleRepository.countByIsEnabledTrue()).thenReturn(10L);
        when(accountRepository.countSyntheticByRiskTier()).thenReturn(List.of());

        DemoMetricsResponse metrics = service.getDemoMetrics();

        assertThat(metrics.isSynthetic()).isTrue();
        assertThat(metrics.enabledDetectionRules()).isEqualTo(10L);
        assertThat(metrics.riskDistribution()).containsEntry("LOW", 0L).containsEntry("CRITICAL", 0L);
    }

    private Account account(String number, String tier, String score) {
        Account a = new Account();
        a.setId(UUID.randomUUID());
        a.setAccountNumber(number);
        a.setAccountType("CHECKING");
        a.setRiskTier(tier);
        a.setRiskScore(new BigDecimal(score));
        a.setSynthetic(true);
        return a;
    }

    private Transaction tx(Account sender, Account receiver, String amount, Instant ts) {
        Transaction t = new Transaction();
        t.setId(UUID.randomUUID());
        t.setSenderAccount(sender);
        t.setReceiverAccount(receiver);
        t.setAmount(new BigDecimal(amount));
        t.setCurrency("USD");
        t.setTxTimestamp(ts);
        t.setRiskScore(new BigDecimal("80.00"));
        t.setFlagged(true);
        t.setSynthetic(true);
        return t;
    }
}
